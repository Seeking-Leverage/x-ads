import { existsSync } from "node:fs";
import { clientPath } from "./paths.js";
import { readJson, writeJson, writeText } from "./io.js";
import { loadClient } from "./client.js";
import { loadClientEnv } from "./env.js";
import { McpClient } from "./mcp/client.js";
import type { McpTransport } from "./mcp/transport.js";
import { sumOutcomes, type NormalizedMetricRow } from "./metrics.js";

export type LagBanner = {
  hours: number;
  days: number;
  messages: string[];
};

export function reportingLag(toDate: string, now = new Date()): LagBanner {
  const end = new Date(`${toDate}T23:59:59Z`);
  const ms = now.getTime() - end.getTime();
  const hours = ms / 3_600_000;
  const days = ms / 86_400_000;
  const messages: string[] = [];
  if (hours < 24) messages.push("REPORTING LAG: --to is within 24 hours. Metrics are unsettled.");
  if (days < 3) messages.push("REPORTING LAG: --to is within 3 days. Spend is unsettled.");
  if (days < 14) messages.push("REPORTING LAG: --to is within 14 days. Billing and spam adjustments are still possible.");
  return { hours, days, messages };
}

export type XReportFixture = {
  spend_usd: number;
  impressions: number;
  link_clicks: number;
  site_visits: number;
  landing_page_views: number;
  conversions: Record<string, number>;
  placements: Record<string, { impressions: number; spend_usd: number }>;
  conversion_level_note?: string;
};

export type ReportResult = {
  markdown: string;
  json: Record<string, unknown>;
};

function metricFromX(fixture: XReportFixture, name: string): number {
  if (name === "link_clicks") return fixture.link_clicks;
  if (name === "site_visits") return fixture.site_visits;
  if (name === "landing_page_views") return fixture.landing_page_views;
  if (name === "impressions") return fixture.impressions;
  return fixture.conversions[name] ?? 0;
}

export async function runReport(
  root: string,
  slug: string,
  options: {
    from: string;
    to: string;
    fixture?: XReportFixture;
    transport?: McpTransport;
    now?: Date;
  },
): Promise<ReportResult> {
  const client = loadClient(root, slug);
  const env = loadClientEnv(root, slug);
  const mcp = new McpClient({
    root,
    slug,
    mode: "read",
    accessToken: env.accessToken,
    readOnlyToken: env.readOnlyToken,
    transport: options.transport,
  });

  if (!mcp.endpoint.includes("read_only=true")) {
    throw new Error("bin/report must connect to the read-only MCP endpoint.");
  }

  let fixture = options.fixture;
  if (!fixture) {
    const stats = await mcp.call("get_account_stats", {
      account_id: env.accountId,
      start_time: `${options.from}T00:00:00Z`,
      end_time: `${options.to}T00:00:00Z`,
      placement: "ALL_ON_TWITTER",
    });
    await mcp.call("get_campaign_reach", {
      account_id: env.accountId,
      start_time: `${options.from}T00:00:00Z`,
      end_time: `${options.to}T00:00:00Z`,
    });
    for (const placement of ["ALL_ON_TWITTER", "SPOTLIGHT", "TREND"]) {
      await mcp.call("get_account_stats", {
        account_id: env.accountId,
        start_time: `${options.from}T00:00:00Z`,
        end_time: `${options.to}T00:00:00Z`,
        placement,
      });
    }
    const publisherEnabled = client.campaign.campaigns.some((campaign) => campaign.allow_publisher_network);
    if (publisherEnabled) {
      await mcp.call("get_account_stats", {
        account_id: env.accountId,
        start_time: `${options.from}T00:00:00Z`,
        end_time: `${options.to}T00:00:00Z`,
        placement: "PUBLISHER_NETWORK",
      });
    }
    fixture = coerceFixture(stats.result);
  }

  const metricsPath = clientPath(root, slug, "business-metrics", "imported.json");
  const businessRows: NormalizedMetricRow[] = existsSync(metricsPath)
    ? (readJson<{ rows: NormalizedMetricRow[] }>(metricsPath).rows ?? [])
    : [];

  const lag = reportingLag(options.to, options.now);
  const optimizationValue = metricFromX(fixture, client.goals.optimization_metric);
  const successValue = sumOutcomes(businessRows, client.goals.success_metric);
  const visitRatio =
    fixture.link_clicks > 0 ? Number((fixture.site_visits / fixture.link_clicks).toFixed(3)) : null;

  const json = {
    client: slug,
    from: options.from,
    to: options.to,
    endpoint: mcp.endpoint,
    lag,
    x: {
      spend_usd: fixture.spend_usd,
      impressions: fixture.impressions,
      link_clicks: fixture.link_clicks,
      site_visits: fixture.site_visits,
      landing_page_views: fixture.landing_page_views,
      click_to_visit_ratio: visitRatio,
      conversions: fixture.conversions,
      placements: fixture.placements,
    },
    optimization_metric: {
      name: client.goals.optimization_metric,
      value: optimizationValue,
      source: "x",
    },
    success_metric: {
      name: client.goals.success_metric,
      value: successValue,
      target: client.goals.success_target,
      source: "business",
    },
    notes: [
      "optimization_metric comes from X. success_metric comes from imported business outcomes. They are not compared to each other.",
      "iOS opt-out conversions appear only at campaign and ad-group level, not ad level.",
    ],
  };

  const markdown = [
    `# X Ads report: ${slug}`,
    "",
    `Window: ${options.from} to ${options.to}`,
    `Endpoint: ${mcp.endpoint}`,
    "",
    ...lag.messages.map((message) => `> ${message}`),
    lag.messages.length ? "" : "",
    "## Delivery and clicks",
    "",
    "| Spend USD | Impressions | Link Clicks | Site Visits | Landing Page Views | Click-to-visit ratio |",
    "| ---: | ---: | ---: | ---: | ---: | ---: |",
    `| ${fixture.spend_usd} | ${fixture.impressions} | ${fixture.link_clicks} | ${fixture.site_visits} | ${fixture.landing_page_views} | ${visitRatio ?? "n/a"} |`,
    "",
    "## Metric separation",
    "",
    "| optimization_metric (X) | value | success_metric (business) | value | success_target |",
    "| --- | ---: | --- | ---: | ---: |",
    `| ${client.goals.optimization_metric} | ${optimizationValue} | ${client.goals.success_metric} | ${successValue} | ${client.goals.success_target} |`,
    "",
    "Do not compare the X optimization metric against the business success target.",
    "",
    "## Placement split",
    "",
    "| Placement | Impressions | Spend USD |",
    "| --- | ---: | ---: |",
    ...Object.entries(fixture.placements).map(
      ([placement, row]) => `| ${placement} | ${row.impressions} | ${row.spend_usd} |`,
    ),
    "",
    "## Conversions by event",
    "",
    ...Object.entries(fixture.conversions).map(([event, value]) => `- ${event}: ${value}`),
    "",
    "> iOS opt-out conversions appear only at campaign and ad-group level.",
    "",
  ].join("\n");

  const outDir = clientPath(root, slug, "reports");
  writeText(`${outDir}/latest.md`, markdown);
  writeJson(`${outDir}/latest.json`, json);
  return { markdown, json };
}

function coerceFixture(result: unknown): XReportFixture {
  if (result && typeof result === "object" && "link_clicks" in (result as object)) {
    return result as XReportFixture;
  }
  return {
    spend_usd: 0,
    impressions: 0,
    link_clicks: 0,
    site_visits: 0,
    landing_page_views: 0,
    conversions: {},
    placements: {
      ALL_ON_TWITTER: { impressions: 0, spend_usd: 0 },
      SPOTLIGHT: { impressions: 0, spend_usd: 0 },
      TREND: { impressions: 0, spend_usd: 0 },
    },
  };
}

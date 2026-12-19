import { existsSync } from "node:fs";
import { clientPath } from "./paths.js";
import { readJson, writeJson, writeText } from "./io.js";
import { loadClient } from "./client.js";
import { loadClientEnv } from "./env.js";
import { McpClient } from "./mcp/client.js";
import type { McpTransport } from "./mcp/transport.js";
import { sumOutcomes, type NormalizedMetricRow } from "./metrics.js";
import {
  buildHypothesisSlices,
  emptyDelivery,
  isReportSlice,
  rowsInWindow,
  type DeliverySlice,
  type ReportSlice,
} from "./analysis.js";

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
  campaigns?: Record<string, DeliverySlice>;
  line_items?: Record<string, DeliverySlice>;
  creatives?: Record<string, DeliverySlice>;
};

export type ReportResult = {
  markdown: string;
  json: Record<string, unknown>;
};

export type ReportOptions = {
  from: string;
  to: string;
  fixture?: XReportFixture;
  transport?: McpTransport;
  now?: Date;
  by?: string;
  campaign?: string;
  lineItem?: string;
  metrics?: string[];
};

function metricFromX(fixture: XReportFixture, name: string): number {
  if (name === "link_clicks") return fixture.link_clicks;
  if (name === "site_visits") return fixture.site_visits;
  if (name === "landing_page_views") return fixture.landing_page_views;
  if (name === "impressions") return fixture.impressions;
  if (name === "spend_usd") return fixture.spend_usd;
  return fixture.conversions[name] ?? 0;
}

function asDelivery(value: unknown): DeliverySlice | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (!("link_clicks" in row) && !("impressions" in row) && !("spend_usd" in row)) return null;
  return {
    spend_usd: Number(row.spend_usd ?? 0),
    impressions: Number(row.impressions ?? 0),
    link_clicks: Number(row.link_clicks ?? 0),
    site_visits: Number(row.site_visits ?? 0),
    landing_page_views: Number(row.landing_page_views ?? 0),
  };
}

function extraMetricValue(
  name: string,
  fixture: XReportFixture,
  businessRows: NormalizedMetricRow[],
): { name: string; value: number; source: "x" | "business" } {
  const fromX = metricFromX(fixture, name);
  const fromBusiness = sumOutcomes(businessRows, name);
  if (fromBusiness > 0 || businessRows.some((row) => name in row.outcomes)) {
    return { name, value: fromBusiness, source: "business" };
  }
  if (name === "revenue" || name === "revenue_usd") {
    return {
      name,
      value: businessRows.reduce((sum, row) => sum + (row.revenue ?? 0), 0),
      source: "business",
    };
  }
  return { name, value: fromX, source: "x" };
}

export async function runReport(root: string, slug: string, options: ReportOptions): Promise<ReportResult> {
  const client = loadClient(root, slug);
  const env = loadClientEnv(root, slug);
  const by: ReportSlice = options.by && isReportSlice(options.by) ? options.by : "hypothesis";
  if (options.by && !isReportSlice(options.by)) {
    throw new Error(`Unknown --by ${options.by}. Use account, campaign, line_item, hypothesis, or placement.`);
  }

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
    const placements: Record<string, { impressions: number; spend_usd: number }> = {};
    const placementNames = ["ALL_ON_TWITTER", "SPOTLIGHT", "TREND"];
    const publisherEnabled = client.campaign.campaigns.some((campaign) => campaign.allow_publisher_network);
    if (publisherEnabled) placementNames.push("PUBLISHER_NETWORK");
    for (const placement of placementNames) {
      const placementStats = await mcp.call("get_account_stats", {
        account_id: env.accountId,
        start_time: `${options.from}T00:00:00Z`,
        end_time: `${options.to}T00:00:00Z`,
        placement,
      });
      const delivery = asDelivery(placementStats.result) ?? emptyDelivery();
      placements[placement] = { impressions: delivery.impressions, spend_usd: delivery.spend_usd };
    }

    const lineItemStats: Record<string, DeliverySlice> = {};
    for (const campaign of client.campaign.campaigns) {
      for (const item of campaign.line_items) {
        const remoteId = client.state.line_items[item.id];
        if (!remoteId) continue;
        const itemStats = await mcp.call("get_account_stats", {
          account_id: env.accountId,
          entity: "LINE_ITEM",
          entity_ids: remoteId,
          start_time: `${options.from}T00:00:00Z`,
          end_time: `${options.to}T00:00:00Z`,
        });
        const delivery = asDelivery(itemStats.result);
        if (delivery) lineItemStats[item.id] = delivery;
      }
    }

    fixture = coerceFixture(stats.result, placements, lineItemStats);
  }

  const metricsPath = clientPath(root, slug, "business-metrics", "imported.json");
  const importedRows: NormalizedMetricRow[] = existsSync(metricsPath)
    ? (readJson<{ rows: NormalizedMetricRow[] }>(metricsPath).rows ?? [])
    : [];
  const businessRows = rowsInWindow(importedRows, options.from, options.to).filter((row) => {
    if (options.campaign && row.campaign !== options.campaign && row.utm_campaign !== options.campaign) return false;
    if (options.lineItem && row.ad_group !== options.lineItem && row.utm_content !== options.lineItem) return false;
    return true;
  });

  const lag = reportingLag(options.to, options.now);
  const optimizationValue = metricFromX(fixture, client.goals.optimization_metric);
  const successValue = sumOutcomes(businessRows, client.goals.success_metric);
  const visitRatio =
    fixture.link_clicks > 0 ? Number((fixture.site_visits / fixture.link_clicks).toFixed(3)) : null;
  const slices = buildHypothesisSlices({
    campaign: client.campaign,
    rows: businessRows,
    successMetric: client.goals.success_metric,
    lineItemStats: fixture.line_items,
    learnings: client.learnings.learnings,
    campaignFilter: options.campaign,
    lineItemFilter: options.lineItem,
  });
  const extraMetrics = (options.metrics ?? []).map((name) => extraMetricValue(name, fixture, businessRows));

  const json = {
    client: slug,
    from: options.from,
    to: options.to,
    by,
    filters: {
      campaign: options.campaign ?? null,
      line_item: options.lineItem ?? null,
    },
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
      campaigns: fixture.campaigns ?? {},
      line_items: fixture.line_items ?? {},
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
    extra_metrics: extraMetrics,
    slices,
    notes: [
      "optimization_metric comes from X. success_metric comes from imported business outcomes. They are not compared to each other.",
      "Hypothesis slices join business rows by campaign id, line item id, and UTM fields inside the report window.",
      "This report does not apply keep/cut rules. Those stay deferred until a human writes them down.",
      "iOS opt-out conversions appear only at campaign and ad-group level, not ad level.",
    ],
  };

  const markdown = renderMarkdown({
    slug,
    from: options.from,
    to: options.to,
    by,
    endpoint: mcp.endpoint,
    lag,
    fixture,
    visitRatio,
    optimizationName: client.goals.optimization_metric,
    optimizationValue,
    successName: client.goals.success_metric,
    successValue,
    successTarget: client.goals.success_target,
    extraMetrics,
    slices,
  });

  const outDir = clientPath(root, slug, "reports");
  writeText(`${outDir}/latest.md`, markdown);
  writeJson(`${outDir}/latest.json`, json);
  return { markdown, json };
}

function renderMarkdown(input: {
  slug: string;
  from: string;
  to: string;
  by: ReportSlice;
  endpoint: string;
  lag: LagBanner;
  fixture: XReportFixture;
  visitRatio: number | null;
  optimizationName: string;
  optimizationValue: number;
  successName: string;
  successValue: number;
  successTarget: number;
  extraMetrics: Array<{ name: string; value: number; source: string }>;
  slices: ReturnType<typeof buildHypothesisSlices>;
}): string {
  const lines = [
    `# X Ads report: ${input.slug}`,
    "",
    `Window: ${input.from} to ${input.to}`,
    `Slice: ${input.by}`,
    `Endpoint: ${input.endpoint}`,
    "",
    ...input.lag.messages.map((message) => `> ${message}`),
    input.lag.messages.length ? "" : "",
    "## Delivery and clicks",
    "",
    "| Spend USD | Impressions | Link Clicks | Site Visits | Landing Page Views | Click-to-visit ratio |",
    "| ---: | ---: | ---: | ---: | ---: | ---: |",
    `| ${input.fixture.spend_usd} | ${input.fixture.impressions} | ${input.fixture.link_clicks} | ${input.fixture.site_visits} | ${input.fixture.landing_page_views} | ${input.visitRatio ?? "n/a"} |`,
    "",
    "## Metric separation",
    "",
    "| optimization_metric (X) | value | success_metric (business) | value | success_target |",
    "| --- | ---: | --- | ---: | ---: |",
    `| ${input.optimizationName} | ${input.optimizationValue} | ${input.successName} | ${input.successValue} | ${input.successTarget} |`,
    "",
    "Do not compare the X optimization metric against the business success target.",
    "",
  ];

  if (input.extraMetrics.length > 0) {
    lines.push("## Extra metrics", "", "| metric | value | source |", "| --- | ---: | --- |");
    for (const metric of input.extraMetrics) {
      lines.push(`| ${metric.name} | ${metric.value} | ${metric.source} |`);
    }
    lines.push("");
  }

  if (input.by === "hypothesis" || input.by === "line_item" || input.by === "campaign") {
    lines.push(
      "## Hypothesis slices",
      "",
      "Each sandbox line item is a separate test. X delivery and business outcomes stay in separate columns.",
      "",
      `| Campaign | Line item | Hypothesis | Variable | ${input.optimizationName} (X) | Site visits (X) | ${input.successName} (business) | Revenue | Prior learning |`,
      "| --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |",
    );
    for (const slice of input.slices) {
      const xClicks = slice.x?.link_clicks ?? "n/a";
      const xVisits = slice.x?.site_visits ?? "n/a";
      const optimization =
        input.optimizationName === "link_clicks"
          ? xClicks
          : input.optimizationName === "site_visits"
            ? xVisits
            : (slice.x as Record<string, number> | null)?.[input.optimizationName] ?? "n/a";
      lines.push(
        `| ${slice.campaign_id} | ${slice.line_item_id} | ${slice.hypothesis_id ?? "none"} | ${slice.variable_tested ?? "n/a"} | ${optimization} | ${xVisits} | ${slice.business.success_metric} | ${slice.business.revenue} | ${slice.prior_outcome ?? "none"} |`,
      );
    }
    lines.push("");
    for (const slice of input.slices) {
      if (slice.statement) {
        lines.push(`- ${slice.hypothesis_id}: ${slice.statement}`);
      }
    }
    if (input.slices.some((slice) => slice.statement)) lines.push("");
  }

  if (input.by === "campaign") {
    lines.push("## Campaign split", "", "| Campaign | Role | Business success | Revenue |", "| --- | --- | ---: | ---: |");
    const byCampaign = new Map<string, { role: string; success: number; revenue: number }>();
    for (const slice of input.slices) {
      const current = byCampaign.get(slice.campaign_id) ?? { role: slice.campaign_role, success: 0, revenue: 0 };
      current.success += slice.business.success_metric;
      current.revenue += slice.business.revenue;
      byCampaign.set(slice.campaign_id, current);
    }
    for (const [campaignId, row] of byCampaign) {
      lines.push(`| ${campaignId} | ${row.role} | ${row.success} | ${row.revenue} |`);
    }
    lines.push("");
  }

  lines.push(
    "## Placement split",
    "",
    "| Placement | Impressions | Spend USD |",
    "| --- | ---: | ---: |",
    ...Object.entries(input.fixture.placements).map(
      ([placement, row]) => `| ${placement} | ${row.impressions} | ${row.spend_usd} |`,
    ),
    "",
    "## Conversions by event",
    "",
    ...Object.entries(input.fixture.conversions).map(([event, value]) => `- ${event}: ${value}`),
    "",
    "> iOS opt-out conversions appear only at campaign and ad-group level.",
    "",
    "> Keep/cut decisions stay with a human. This report does not encode spend multiples, fatigue, or scaling ratios.",
    "",
  );

  return lines.join("\n");
}

function coerceFixture(
  result: unknown,
  placements: Record<string, { impressions: number; spend_usd: number }>,
  lineItems: Record<string, DeliverySlice>,
): XReportFixture {
  const delivery = asDelivery(result);
  if (result && typeof result === "object" && "link_clicks" in (result as object)) {
    const fixture = result as XReportFixture;
    return {
      ...fixture,
      placements: Object.keys(fixture.placements ?? {}).length ? fixture.placements : placements,
      line_items: fixture.line_items ?? lineItems,
    };
  }
  return {
    spend_usd: delivery?.spend_usd ?? 0,
    impressions: delivery?.impressions ?? 0,
    link_clicks: delivery?.link_clicks ?? 0,
    site_visits: delivery?.site_visits ?? 0,
    landing_page_views: delivery?.landing_page_views ?? 0,
    conversions: {},
    placements,
    line_items: lineItems,
  };
}

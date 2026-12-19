import type { CampaignFile, LearningEntry } from "./schemas.js";
import type { NormalizedMetricRow } from "./metrics.js";

export const REPORT_SLICES = ["account", "campaign", "line_item", "hypothesis", "placement"] as const;
export type ReportSlice = (typeof REPORT_SLICES)[number];

export type DeliverySlice = {
  spend_usd: number;
  impressions: number;
  link_clicks: number;
  site_visits: number;
  landing_page_views: number;
};

export type HypothesisSlice = {
  campaign_id: string;
  campaign_role: string;
  line_item_id: string;
  line_item_name: string;
  hypothesis_id: string | null;
  variable_tested: string | null;
  statement: string | null;
  prior_outcome: string | null;
  x: DeliverySlice | null;
  business: {
    rows: number;
    outcomes: Record<string, number>;
    revenue: number;
    success_metric: number;
  };
};

export function isReportSlice(value: string): value is ReportSlice {
  return (REPORT_SLICES as readonly string[]).includes(value);
}

export function rowsInWindow(rows: NormalizedMetricRow[], from: string, to: string): NormalizedMetricRow[] {
  return rows.filter((row) => row.date >= from && row.date <= to);
}

export function rowMatchesLineItem(row: NormalizedMetricRow, campaignId: string, lineItemId: string): boolean {
  const campaignMatch =
    !row.campaign && !row.utm_campaign
      ? true
      : row.campaign === campaignId || row.utm_campaign === campaignId;
  const lineMatch =
    row.ad_group === lineItemId || row.utm_content === lineItemId || row.utm_content?.startsWith(`${lineItemId}:`);
  return Boolean(campaignMatch && lineMatch);
}

export function sumOutcomeMap(rows: NormalizedMetricRow[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const row of rows) {
    for (const [name, value] of Object.entries(row.outcomes)) {
      totals[name] = (totals[name] ?? 0) + value;
    }
  }
  return totals;
}

export function sumRevenue(rows: NormalizedMetricRow[]): number {
  return rows.reduce((sum, row) => sum + (row.revenue ?? 0), 0);
}

export function emptyDelivery(): DeliverySlice {
  return {
    spend_usd: 0,
    impressions: 0,
    link_clicks: 0,
    site_visits: 0,
    landing_page_views: 0,
  };
}

export function buildHypothesisSlices(options: {
  campaign: CampaignFile;
  rows: NormalizedMetricRow[];
  successMetric: string;
  lineItemStats?: Record<string, DeliverySlice>;
  learnings: LearningEntry[];
  campaignFilter?: string;
  lineItemFilter?: string;
}): HypothesisSlice[] {
  const slices: HypothesisSlice[] = [];
  for (const campaign of options.campaign.campaigns) {
    if (options.campaignFilter && campaign.id !== options.campaignFilter) continue;
    for (const item of campaign.line_items) {
      if (options.lineItemFilter && item.id !== options.lineItemFilter) continue;
      const matched = options.rows.filter((row) => rowMatchesLineItem(row, campaign.id, item.id));
      const outcomes = sumOutcomeMap(matched);
      const prior = [...options.learnings]
        .reverse()
        .find((entry) => entry.hypothesis_id === item.hypothesis?.id);
      slices.push({
        campaign_id: campaign.id,
        campaign_role: campaign.role,
        line_item_id: item.id,
        line_item_name: item.name,
        hypothesis_id: item.hypothesis?.id ?? null,
        variable_tested: item.hypothesis?.variable_tested ?? null,
        statement: item.hypothesis?.statement ?? null,
        prior_outcome: prior?.outcome ?? null,
        x: options.lineItemStats?.[item.id] ?? null,
        business: {
          rows: matched.length,
          outcomes,
          revenue: sumRevenue(matched),
          success_metric: outcomes[options.successMetric] ?? 0,
        },
      });
    }
  }
  return slices;
}

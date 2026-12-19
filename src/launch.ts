import { clientPath } from "./paths.js";
import { writeJson } from "./io.js";
import { loadClientEnv } from "./env.js";
import { usdToMicro } from "./money.js";
import { appendStandardUtms } from "./utm.js";
import { hasErrors, formatFindings } from "./findings.js";
import { runCheck } from "./check/index.js";
import { McpClient, type ConfirmFn } from "./mcp/client.js";
import type { McpTransport } from "./mcp/transport.js";
import type { State } from "./schemas.js";

export type LaunchOptions = {
  dryRun?: boolean;
  offlineCheck?: boolean;
  confirm?: ConfirmFn;
  transport?: McpTransport;
  skipConfirm?: boolean;
};

function extractId(result: unknown, fallback: string): string {
  if (result && typeof result === "object") {
    const data = (result as { data?: { id?: string } }).data;
    if (data?.id) return data.id;
    const id = (result as { id?: string }).id;
    if (id) return id;
  }
  return fallback;
}

export async function runLaunch(root: string, slug: string, options: LaunchOptions = {}): Promise<{
  dryRun: boolean;
  planned: Array<{ tool: string; payload: Record<string, unknown> }>;
  state: State;
}> {
  const check = await runCheck(root, slug, { offline: options.offlineCheck ?? options.dryRun ?? false });
  if (hasErrors(check.findings)) {
    throw new Error(`bin/check failed; launch aborted.\n${formatFindings(check.findings)}`);
  }

  const env = loadClientEnv(root, slug);
  const accountId = env.accountId ?? "act_0000000000";
  const client = new McpClient({
    root,
    slug,
    mode: "write",
    accessToken: env.accessToken,
    transport: options.transport,
    confirm: options.confirm,
    dryRun: options.dryRun,
    skipConfirm: options.skipConfirm,
    logPath: clientPath(root, slug, "logs", "launch.log"),
  });

  const state: State = {
    campaigns: { ...check.client.state.campaigns },
    line_items: { ...check.client.state.line_items },
    targeting: { ...check.client.state.targeting },
    cards: { ...check.client.state.cards },
    posts: { ...check.client.state.posts },
    promoted_posts: { ...check.client.state.promoted_posts },
    activated_campaigns: { ...check.client.state.activated_campaigns },
    activated_line_items: { ...check.client.state.activated_line_items },
  };
  const planned: Array<{ tool: string; payload: Record<string, unknown> }> = [];

  const execute = async (tool: string, payload: Record<string, unknown>) => {
    planned.push({ tool, payload });
    if (options.dryRun) {
      process.stdout.write(`DRY-RUN ${tool}\n${JSON.stringify(payload, null, 2)}\n`);
      return { data: { id: `dry_${tool}_${planned.length}`, entity_status: payload.entity_status } };
    }
    const response = await client.call(tool, payload);
    return response.result;
  };

  for (const campaign of check.client.campaign.campaigns) {
    if (campaign.promoted_only) {
      process.stdout.write(
        `WARNING: promoted_only/nullcast is true for ${campaign.id}. Promoted-only posts cannot be changed after publish.\n`,
      );
    } else {
      process.stdout.write(
        `WARNING: promoted_only is false for ${campaign.id}. Organic posts cannot be switched to promoted-only after publish.\n`,
      );
    }

    if (!state.campaigns[campaign.id]) {
      const payload = {
        account_id: accountId,
        funding_instrument_id: campaign.funding_instrument_id,
        name: campaign.name,
        daily_budget_usd: campaign.daily_budget_usd,
        total_budget_usd: campaign.total_budget_usd,
        daily_budget_amount_local_micro: usdToMicro(campaign.daily_budget_usd),
        total_budget_amount_local_micro: usdToMicro(campaign.total_budget_usd),
        entity_status: "DRAFT",
      };
      const result = await execute("create_campaign", payload);
      state.campaigns[campaign.id] = extractId(result, `draft_campaign_${campaign.id}`);
    }

    for (const item of campaign.line_items) {
      if (!state.line_items[item.id]) {
        const payload = {
          account_id: accountId,
          campaign_id: state.campaigns[campaign.id],
          name: item.name,
          objective: item.objective,
          product_type: item.product_type,
          placements: item.placements.join(","),
          daily_budget_usd: item.daily_budget_usd,
          total_budget_usd: item.total_budget_usd,
          daily_budget_amount_local_micro: usdToMicro(item.daily_budget_usd),
          total_budget_amount_local_micro: usdToMicro(item.total_budget_usd),
          goal: item.goal,
          bid_strategy: item.bid_strategy,
          primary_web_event_tag: item.primary_web_event_tag,
          advertiser_domain: item.advertiser_domain,
          entity_status: "DRAFT",
        };
        const result = await execute("create_line_item", payload);
        state.line_items[item.id] = extractId(result, `draft_line_${item.id}`);
      }

      const targetingKey = item.id;
      if (!state.targeting[targetingKey]?.length) {
        const criteria: Array<Record<string, unknown>> = [];
        for (const location of item.targeting.locations) {
          criteria.push({
            account_id: accountId,
            line_item_id: state.line_items[item.id],
            targeting_type: "LOCATION",
            targeting_value: location,
            operator_type: "EQ",
          });
        }
        for (const keyword of item.targeting.keywords ?? []) {
          criteria.push({
            account_id: accountId,
            line_item_id: state.line_items[item.id],
            targeting_type: "BROAD_KEYWORD",
            targeting_value: keyword,
            operator_type: "EQ",
          });
        }
        for (const interest of item.targeting.interests ?? []) {
          criteria.push({
            account_id: accountId,
            line_item_id: state.line_items[item.id],
            targeting_type: "INTEREST",
            targeting_value: interest,
            operator_type: "EQ",
          });
        }
        const ids: string[] = [];
        for (const criterion of criteria) {
          const result = await execute("add_targeting_criterion", criterion);
          ids.push(extractId(result, `draft_targeting_${ids.length}`));
        }
        state.targeting[targetingKey] = ids;
      }

      for (const creative of item.creatives) {
        const dest = appendStandardUtms(creative.destination_url, {
          campaignId: campaign.id,
          lineItemId: item.id,
          creativeId: creative.id,
        });
        if (creative.card_headline && !state.cards[creative.id]) {
          const result = await execute("create_card", {
            account_id: accountId,
            name: creative.id,
            headline: creative.card_headline,
            website_url: dest,
          });
          state.cards[creative.id] = extractId(result, `draft_card_${creative.id}`);
        }
        if (!state.posts[creative.id]) {
          const result = await execute("create_ad_post", {
            account_id: accountId,
            text: creative.text,
            card_uri: state.cards[creative.id] ? `card://${state.cards[creative.id]}` : undefined,
            nullcast: campaign.promoted_only !== false,
            destination_url: dest,
          });
          state.posts[creative.id] = extractId(result, `draft_post_${creative.id}`);
        }
        const promoKey = `${item.id}:${creative.id}`;
        if (!state.promoted_posts[promoKey]) {
          const result = await execute("promote_post", {
            account_id: accountId,
            line_item_id: state.line_items[item.id],
            post_id: state.posts[creative.id],
          });
          state.promoted_posts[promoKey] = extractId(result, `draft_promo_${promoKey}`);
        }
      }
    }
  }

  if (!options.dryRun) {
    writeJson(clientPath(root, slug, "state.json"), state);
  }

  return { dryRun: Boolean(options.dryRun), planned, state };
}

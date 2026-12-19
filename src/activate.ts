import { clientPath } from "./paths.js";
import { writeJson } from "./io.js";
import { loadClientEnv } from "./env.js";
import { hasErrors, formatFindings } from "./findings.js";
import { runCheck } from "./check/index.js";
import { McpClient, type ConfirmFn } from "./mcp/client.js";
import { ACTIVATE_WRITE_ALLOWLIST } from "./mcp/policy.js";
import type { McpTransport } from "./mcp/transport.js";
import type { State } from "./schemas.js";

export type ActivateOptions = {
  dryRun?: boolean;
  offlineCheck?: boolean;
  confirm?: ConfirmFn;
  transport?: McpTransport;
  skipConfirm?: boolean;
};

function isPlaceholderId(id: string | undefined): boolean {
  return !id || id.startsWith("dry_") || id.startsWith("draft_");
}

export async function runActivate(
  root: string,
  slug: string,
  options: ActivateOptions = {},
): Promise<{
  dryRun: boolean;
  planned: Array<{ tool: string; payload: Record<string, unknown> }>;
  state: State;
}> {
  const check = await runCheck(root, slug, { offline: options.offlineCheck ?? options.dryRun ?? false });
  if (hasErrors(check.findings)) {
    throw new Error(`bin/check failed; activate aborted.\n${formatFindings(check.findings)}`);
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
    allowlist: ACTIVATE_WRITE_ALLOWLIST,
    logPath: clientPath(root, slug, "logs", "ops.log"),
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
      return;
    }
    await client.call(tool, payload);
  };

  const resolveId = (stored: string | undefined, localId: string, kind: string): string => {
    if (!isPlaceholderId(stored)) return stored as string;
    if (options.dryRun) return stored ?? `dry_${localId}`;
    throw new Error(`Refused: ${kind} ${localId} has no launched X id in state.json. Run bin/launch first.`);
  };

  for (const campaign of check.client.campaign.campaigns) {
    const campaignId = resolveId(state.campaigns[campaign.id], campaign.id, "campaign");

    for (const item of campaign.line_items) {
      const lineItemId = resolveId(state.line_items[item.id], item.id, "line item");
      if (!state.activated_line_items[item.id]) {
        await execute("activate_line_item", {
          account_id: accountId,
          line_item_id: lineItemId,
        });
        if (!options.dryRun) state.activated_line_items[item.id] = true;
      }
    }

    if (!state.activated_campaigns[campaign.id]) {
      process.stdout.write(
        `WARNING: activating ${campaign.id} can start spend up to the limits.yaml ceilings.\n`,
      );
      await execute("activate_campaign", {
        account_id: accountId,
        campaign_id: campaignId,
      });
      if (!options.dryRun) state.activated_campaigns[campaign.id] = true;
    }
  }

  if (!options.dryRun) {
    writeJson(clientPath(root, slug, "state.json"), state);
  }

  return { dryRun: Boolean(options.dryRun), planned, state };
}

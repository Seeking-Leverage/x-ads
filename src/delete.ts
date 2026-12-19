import { clientPath } from "./paths.js";
import { writeJson } from "./io.js";
import { loadClientEnv } from "./env.js";
import { loadClient } from "./client.js";
import { McpClient, type ConfirmFn } from "./mcp/client.js";
import { DELETE_WRITE_ALLOWLIST, isDeleteTool } from "./mcp/policy.js";
import type { McpTransport } from "./mcp/transport.js";
import type { State } from "./schemas.js";

export type DeleteOptions = {
  dryRun?: boolean;
  confirm?: ConfirmFn;
  transport?: McpTransport;
  skipConfirm?: boolean;
  tool: string;
  payload?: Record<string, unknown>;
};

function pruneIds(map: Record<string, string>, id: string): void {
  for (const [localId, remoteId] of Object.entries(map)) {
    if (remoteId === id) delete map[localId];
  }
}

function pruneState(state: State, tool: string, payload: Record<string, unknown>): State {
  const next: State = {
    campaigns: { ...state.campaigns },
    line_items: { ...state.line_items },
    targeting: { ...state.targeting },
    cards: { ...state.cards },
    posts: { ...state.posts },
    promoted_posts: { ...state.promoted_posts },
    activated_campaigns: { ...state.activated_campaigns },
    activated_line_items: { ...state.activated_line_items },
  };
  const id = String(payload.id ?? payload.campaign_id ?? payload.line_item_id ?? payload.card_id ?? payload.promoted_post_id ?? "");
  if (!id) return next;

  if (tool === "delete_ads_object") {
    const type = String(payload.type ?? payload.entity_type ?? "");
    if (type === "campaign" || payload.campaign_id) {
      pruneIds(next.campaigns, id);
      for (const localId of Object.keys(next.activated_campaigns)) {
        if (!next.campaigns[localId]) delete next.activated_campaigns[localId];
      }
    }
    if (type === "line_item" || payload.line_item_id) {
      pruneIds(next.line_items, id);
      for (const localId of Object.keys(next.activated_line_items)) {
        if (!next.line_items[localId]) delete next.activated_line_items[localId];
      }
    }
    if (type === "card") pruneIds(next.cards, id);
    if (type === "promoted_tweet" || type === "promoted_post") pruneIds(next.promoted_posts, id);
  }
  if (tool === "delete_card") pruneIds(next.cards, id);
  if (tool === "delete_promoted_post") pruneIds(next.promoted_posts, id);
  return next;
}

export async function runDelete(
  root: string,
  slug: string,
  options: DeleteOptions,
): Promise<{
  dryRun: boolean;
  planned: Array<{ tool: string; payload: Record<string, unknown> }>;
  state: State;
}> {
  if (!isDeleteTool(options.tool) || !DELETE_WRITE_ALLOWLIST.has(options.tool)) {
    throw new Error(`Refused: ${options.tool} is not a delete tool.`);
  }

  const clientState = loadClient(root, slug);
  const env = loadClientEnv(root, slug);
  const payload: Record<string, unknown> = {
    account_id: env.accountId ?? "act_0000000000",
    ...(options.payload ?? {}),
  };
  if (Object.keys(payload).length < 2) {
    throw new Error("Refused: delete needs a target id. Pass flags such as --id or --card-id.");
  }

  const client = new McpClient({
    root,
    slug,
    mode: "write",
    accessToken: env.accessToken,
    transport: options.transport,
    confirm: options.confirm,
    dryRun: options.dryRun,
    skipConfirm: options.skipConfirm,
    allowlist: DELETE_WRITE_ALLOWLIST,
    logPath: clientPath(root, slug, "logs", "ops.log"),
  });

  const planned = [{ tool: options.tool, payload }];
  if (options.dryRun) {
    process.stdout.write(`DRY-RUN ${options.tool}\n${JSON.stringify(payload, null, 2)}\n`);
    return { dryRun: true, planned, state: clientState.state };
  }

  await client.call(options.tool, payload);
  const state = pruneState(clientState.state, options.tool, payload);
  writeJson(clientPath(root, slug, "state.json"), state);
  return { dryRun: false, planned, state };
}

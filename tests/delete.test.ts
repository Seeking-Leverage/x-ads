import { describe, expect, it } from "vitest";
import { runLaunch } from "../src/launch.js";
import { runDelete } from "../src/delete.js";
import { createMockTransport } from "../src/mcp/mock.js";
import { makeTempClient } from "./helpers.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("delete", () => {
  it("prints a dry-run delete without writing state", async () => {
    const temp = makeTempClient();
    const result = await runDelete(temp.root, temp.slug, {
      dryRun: true,
      tool: "delete_card",
      payload: { card_id: "card_1" },
    });
    expect(result.planned).toEqual([
      {
        tool: "delete_card",
        payload: { account_id: "act_0000000000", card_id: "card_1" },
      },
    ]);
    const state = JSON.parse(readFileSync(join(temp.dir, "state.json"), "utf8"));
    expect(state.cards).toEqual({});
  });

  it("deletes after confirmation and removes matching state ids", async () => {
    const temp = makeTempClient();
    await runLaunch(temp.root, temp.slug, {
      offlineCheck: true,
      transport: createMockTransport(),
      skipConfirm: true,
    });
    const launched = JSON.parse(readFileSync(join(temp.dir, "state.json"), "utf8"));
    const cardId = Object.values(launched.cards)[0] as string;
    const transport = createMockTransport();
    const result = await runDelete(temp.root, temp.slug, {
      tool: "delete_card",
      payload: { card_id: cardId },
      transport,
      skipConfirm: true,
    });
    expect(transport.calls.some((call) => call.tool === "delete_card")).toBe(true);
    expect(Object.values(result.state.cards)).not.toContain(cardId);
  });
});

import { describe, expect, it } from "vitest";
import { McpClient, McpPolicyError } from "../src/mcp/client.js";
import { SpendCeilingError } from "../src/mcp/limits.js";
import { createMockTransport } from "../src/mcp/mock.js";
import { ACTIVATE_WRITE_ALLOWLIST, DELETE_TOOLS, DELETE_WRITE_ALLOWLIST } from "../src/mcp/policy.js";
import { ROOT, makeTempClient } from "./helpers.js";
import { rmSync } from "node:fs";
import { join } from "node:path";

describe("MCP wrapper", () => {
  it("refuses delete tools on the launch allowlist before any network call", async () => {
    const transport = createMockTransport();
    const client = new McpClient({
      root: ROOT,
      slug: "acme-corp",
      mode: "write",
      transport,
      skipConfirm: true,
    });
    for (const tool of DELETE_TOOLS) {
      await expect(client.call(tool, { id: "abc" })).rejects.toBeInstanceOf(McpPolicyError);
    }
    expect(transport.calls).toHaveLength(0);
  });

  it("requires two go confirmations before a delete is sent", async () => {
    const temp = makeTempClient();
    const transport = createMockTransport();
    const prompts: string[] = [];
    const client = new McpClient({
      root: temp.root,
      slug: temp.slug,
      mode: "write",
      transport,
      allowlist: DELETE_WRITE_ALLOWLIST,
      confirm: async (prompt) => {
        prompts.push(prompt);
        return prompts.length === 1;
      },
    });
    await expect(client.call("delete_card", { account_id: "act_0000000000", card_id: "card_1" })).rejects.toBeInstanceOf(
      McpPolicyError,
    );
    expect(prompts).toHaveLength(2);
    expect(transport.calls).toHaveLength(0);

    const confirmed = new McpClient({
      root: temp.root,
      slug: temp.slug,
      mode: "write",
      transport,
      allowlist: DELETE_WRITE_ALLOWLIST,
      confirm: async () => true,
    });
    await confirmed.call("delete_card", { account_id: "act_0000000000", card_id: "card_1" });
    expect(transport.calls.some((call) => call.tool === "delete_card")).toBe(true);
    rmSync(temp.root, { recursive: true, force: true });
  });

  it("refuses activate tools on the launch allowlist before any network call", async () => {
    const transport = createMockTransport();
    const client = new McpClient({
      root: ROOT,
      slug: "acme-corp",
      mode: "write",
      transport,
      skipConfirm: true,
    });
    await expect(client.call("activate_campaign", { campaign_id: "abc" })).rejects.toBeInstanceOf(McpPolicyError);
    await expect(client.call("activate_line_item", { line_item_id: "def" })).rejects.toBeInstanceOf(McpPolicyError);
    expect(transport.calls).toHaveLength(0);
  });

  it("allows activate tools on the activate allowlist", async () => {
    const temp = makeTempClient();
    const transport = createMockTransport();
    const client = new McpClient({
      root: temp.root,
      slug: temp.slug,
      mode: "write",
      transport,
      skipConfirm: true,
      allowlist: ACTIVATE_WRITE_ALLOWLIST,
    });
    await client.call("activate_line_item", { account_id: "act_0000000000", line_item_id: "li_1" });
    await client.call("activate_campaign", { account_id: "act_0000000000", campaign_id: "c_1" });
    expect(transport.calls.filter((call) => call.tool?.startsWith("activate_"))).toHaveLength(2);
    rmSync(temp.root, { recursive: true, force: true });
  });

  it("refuses a write over limits.yaml before any network call", async () => {
    const transport = createMockTransport();
    const client = new McpClient({
      root: ROOT,
      slug: "acme-corp",
      mode: "write",
      transport,
      skipConfirm: true,
    });
    await expect(
      client.call("create_campaign", {
        daily_budget_usd: 80,
        total_budget_usd: 100,
        entity_status: "DRAFT",
      }),
    ).rejects.toBeInstanceOf(SpendCeilingError);
    expect(transport.calls).toHaveLength(0);
  });

  it("refuses a write when limits.yaml is missing before any network call", async () => {
    const temp = makeTempClient();
    rmSync(join(temp.dir, "limits.yaml"));
    const transport = createMockTransport();
    const client = new McpClient({
      root: temp.root,
      slug: temp.slug,
      mode: "write",
      transport,
      skipConfirm: true,
    });
    await expect(
      client.call("create_campaign", {
        daily_budget_usd: 10,
        total_budget_usd: 20,
        entity_status: "DRAFT",
      }),
    ).rejects.toBeInstanceOf(SpendCeilingError);
    expect(transport.calls).toHaveLength(0);
  });

  it("refuses creates that are not DRAFT", async () => {
    const transport = createMockTransport();
    const client = new McpClient({
      root: ROOT,
      slug: "acme-corp",
      mode: "write",
      transport,
      skipConfirm: true,
    });
    await expect(
      client.call("create_campaign", {
        daily_budget_usd: 10,
        total_budget_usd: 20,
        entity_status: "ACTIVE",
      }),
    ).rejects.toBeInstanceOf(McpPolicyError);
    expect(transport.calls).toHaveLength(0);
  });

  it("uses the read-only endpoint in read mode", () => {
    const client = new McpClient({
      root: ROOT,
      slug: "acme-corp",
      mode: "read",
      transport: createMockTransport({ endpoint: "https://ads-api.x.com/mcp?read_only=true" }),
    });
    expect(client.endpoint).toContain("read_only=true");
  });
});

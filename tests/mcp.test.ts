import { describe, expect, it } from "vitest";
import { McpClient, McpPolicyError } from "../src/mcp/client.js";
import { SpendCeilingError } from "../src/mcp/limits.js";
import { createMockTransport } from "../src/mcp/mock.js";
import { HARD_BLOCKED_TOOLS } from "../src/mcp/policy.js";
import { ROOT, makeTempClient } from "./helpers.js";
import { rmSync } from "node:fs";
import { join } from "node:path";

describe("MCP wrapper", () => {
  it("hard-refuses activate and delete tools before any network call", async () => {
    const transport = createMockTransport();
    const client = new McpClient({
      root: ROOT,
      slug: "acme-corp",
      mode: "write",
      transport,
      skipConfirm: true,
    });
    const blocked = ["activate_campaign", "activate_line_item", ...HARD_BLOCKED_TOOLS];
    for (const tool of new Set(blocked)) {
      await expect(client.call(tool, { entity_status: "DRAFT" })).rejects.toBeInstanceOf(McpPolicyError);
    }
    expect(transport.calls).toHaveLength(0);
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

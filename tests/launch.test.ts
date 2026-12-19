import { describe, expect, it } from "vitest";
import { runLaunch } from "../src/launch.js";
import { createMockTransport } from "../src/mcp/mock.js";
import { makeTempClient } from "./helpers.js";

describe("launch", () => {
  it("prints a dry-run sequence without writing live state", async () => {
    const temp = makeTempClient();
    const result = await runLaunch(temp.root, temp.slug, { dryRun: true, offlineCheck: true });
    expect(result.planned.length).toBeGreaterThan(0);
    expect(result.planned.every((call) => call.tool !== "activate_campaign")).toBe(true);
    expect(result.planned.some((call) => call.tool === "create_campaign")).toBe(true);
    const create = result.planned.find((call) => call.tool === "create_campaign");
    expect(create?.payload.entity_status).toBe("DRAFT");
  });

  it("resumes from state.json without duplicating creates", async () => {
    const temp = makeTempClient();
    const transport = createMockTransport();
    const first = await runLaunch(temp.root, temp.slug, {
      offlineCheck: true,
      transport,
      skipConfirm: true,
    });
    const creates = first.planned.filter((call) => call.tool === "create_campaign").length;
    const secondTransport = createMockTransport();
    const second = await runLaunch(temp.root, temp.slug, {
      offlineCheck: true,
      transport: secondTransport,
      skipConfirm: true,
    });
    expect(creates).toBe(1);
    expect(second.planned.filter((call) => call.tool === "create_campaign")).toHaveLength(0);
  });
});

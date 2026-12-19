import { describe, expect, it } from "vitest";
import { runLaunch } from "../src/launch.js";
import { runActivate } from "../src/activate.js";
import { createMockTransport } from "../src/mcp/mock.js";
import { makeTempClient } from "./helpers.js";

describe("activate", () => {
  it("prints a dry-run sequence before launch ids exist", async () => {
    const temp = makeTempClient();
    const result = await runActivate(temp.root, temp.slug, { dryRun: true, offlineCheck: true });
    expect(result.planned.some((call) => call.tool === "activate_line_item")).toBe(true);
    expect(result.planned.some((call) => call.tool === "activate_campaign")).toBe(true);
    expect(result.state.activated_campaigns["sandbox-website-clicks-us"]).toBeUndefined();
  });

  it("refuses live activation before launch writes real ids", async () => {
    const temp = makeTempClient();
    await expect(
      runActivate(temp.root, temp.slug, {
        offlineCheck: true,
        transport: createMockTransport(),
        skipConfirm: true,
      }),
    ).rejects.toThrow(/bin\/launch first/);
  });

  it("activates launched line items and campaigns without using delete tools", async () => {
    const temp = makeTempClient();
    await runLaunch(temp.root, temp.slug, {
      offlineCheck: true,
      transport: createMockTransport(),
      skipConfirm: true,
    });
    const transport = createMockTransport();
    const result = await runActivate(temp.root, temp.slug, {
      offlineCheck: true,
      transport,
      skipConfirm: true,
    });
    expect(result.planned.some((call) => call.tool === "activate_line_item")).toBe(true);
    expect(result.planned.some((call) => call.tool === "activate_campaign")).toBe(true);
    expect(result.planned.every((call) => !call.tool.startsWith("delete_"))).toBe(true);
    expect(result.state.activated_campaigns["sandbox-website-clicks-us"]).toBe(true);
    expect(transport.calls.some((call) => call.tool === "activate_campaign")).toBe(true);
  });

  it("skips ids that are already marked activated", async () => {
    const temp = makeTempClient();
    await runLaunch(temp.root, temp.slug, {
      offlineCheck: true,
      transport: createMockTransport(),
      skipConfirm: true,
    });
    await runActivate(temp.root, temp.slug, {
      offlineCheck: true,
      transport: createMockTransport(),
      skipConfirm: true,
    });
    const second = await runActivate(temp.root, temp.slug, {
      offlineCheck: true,
      transport: createMockTransport(),
      skipConfirm: true,
    });
    expect(second.planned).toHaveLength(0);
  });
});

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { extractBudgets, enforceSpendCeiling, SpendCeilingError } from "../src/mcp/limits.js";
import { ROOT } from "./helpers.js";

const scratchRoots: string[] = [];

function makeLimitsClient(limits: { max_daily_budget_usd: number; max_total_budget_usd: number }): {
  root: string;
  slug: string;
} {
  const scratch = join(ROOT, ".scratch");
  mkdirSync(scratch, { recursive: true });
  const root = mkdtempSync(join(scratch, "limits-"));
  scratchRoots.push(root);
  const slug = "synthetic-client";
  const dir = join(root, "clients", slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "limits.yaml"),
    `max_daily_budget_usd: ${limits.max_daily_budget_usd}\nmax_total_budget_usd: ${limits.max_total_budget_usd}\n`,
  );
  return { root, slug };
}

afterEach(() => {
  while (scratchRoots.length > 0) {
    const root = scratchRoots.pop();
    if (root) rmSync(root, { recursive: true, force: true });
  }
});

describe("spend ceiling budget units", () => {
  it("refuses daily_budget_usd 5000 when max_daily_budget_usd is 100", () => {
    const client = makeLimitsClient({ max_daily_budget_usd: 100, max_total_budget_usd: 1000 });
    expect(() =>
      enforceSpendCeiling(client.root, client.slug, "create_campaign", { daily_budget_usd: 5000 }),
    ).toThrow(SpendCeilingError);
    expect(() =>
      enforceSpendCeiling(client.root, client.slug, "create_campaign", { daily_budget_usd: 5000 }),
    ).toThrow(/No write was sent to X/);
  });

  it("refuses total_budget_usd 25000 over the total ceiling", () => {
    const client = makeLimitsClient({ max_daily_budget_usd: 100, max_total_budget_usd: 1000 });
    expect(() =>
      enforceSpendCeiling(client.root, client.slug, "create_campaign", { total_budget_usd: 25000 }),
    ).toThrow(SpendCeilingError);
    expect(() =>
      enforceSpendCeiling(client.root, client.slug, "create_campaign", { total_budget_usd: 25000 }),
    ).toThrow(/No write was sent to X/);
  });

  it("allows daily_budget_amount_local_micro 50_000_000 under a $100 ceiling and refuses 150_000_000", () => {
    const client = makeLimitsClient({ max_daily_budget_usd: 100, max_total_budget_usd: 1000 });
    expect(() =>
      enforceSpendCeiling(client.root, client.slug, "create_campaign", {
        daily_budget_amount_local_micro: 50_000_000,
      }),
    ).not.toThrow();
    expect(() =>
      enforceSpendCeiling(client.root, client.slug, "create_campaign", {
        daily_budget_amount_local_micro: 150_000_000,
      }),
    ).toThrow(SpendCeilingError);
  });

  it("reads daily_budget_amount_local_micro 500 as $0.0005", () => {
    expect(extractBudgets({ daily_budget_amount_local_micro: 500 })).toEqual({
      dailyUsd: 0.0005,
      totalUsd: undefined,
    });
  });

  it("refuses a payload whose larger daily budget field exceeds the ceiling", () => {
    const client = makeLimitsClient({ max_daily_budget_usd: 100, max_total_budget_usd: 1000 });
    expect(() =>
      enforceSpendCeiling(client.root, client.slug, "create_campaign", {
        daily_budget_usd: 10,
        daily_budget_amount_local_micro: 150_000_000,
      }),
    ).toThrow(SpendCeilingError);
  });

  it("refuses negative, NaN, and non-numeric budgets", () => {
    const client = makeLimitsClient({ max_daily_budget_usd: 100, max_total_budget_usd: 1000 });
    const invalidPayloads: Array<Record<string, unknown>> = [
      { daily_budget_usd: -5 },
      { daily_budget_usd: Number.NaN },
      { daily_budget_usd: "not-a-number" },
      { total_budget_usd: -1 },
      { total_budget_amount_local_micro: Number.NaN },
      { daily_budget_amount_local_micro: "abc" },
      { daily_budget_usd: Number.POSITIVE_INFINITY },
    ];
    for (const payload of invalidPayloads) {
      expect(() => enforceSpendCeiling(client.root, client.slug, "create_campaign", payload)).toThrow(
        SpendCeilingError,
      );
      expect(() => enforceSpendCeiling(client.root, client.slug, "create_campaign", payload)).toThrow(
        /No write was sent to X/,
      );
    }
  });

  it("allows a payload with no budget fields", () => {
    const client = makeLimitsClient({ max_daily_budget_usd: 100, max_total_budget_usd: 1000 });
    expect(extractBudgets({ name: "synthetic-campaign" })).toEqual({
      dailyUsd: undefined,
      totalUsd: undefined,
    });
    expect(() =>
      enforceSpendCeiling(client.root, client.slug, "create_campaign", { name: "synthetic-campaign" }),
    ).not.toThrow();
  });

  it("refuses a bare daily_budget because the unit is unclear", () => {
    const client = makeLimitsClient({ max_daily_budget_usd: 100, max_total_budget_usd: 1000 });
    expect(() =>
      enforceSpendCeiling(client.root, client.slug, "create_campaign", { daily_budget: 50 }),
    ).toThrow(/budget unit is unclear/);
    expect(() =>
      enforceSpendCeiling(client.root, client.slug, "create_campaign", { daily_budget: 50 }),
    ).toThrow(/No write was sent to X/);
  });
});

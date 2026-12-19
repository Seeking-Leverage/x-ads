import { existsSync } from "node:fs";
import { clientPath } from "../paths.js";
import { readYaml } from "../io.js";
import { LimitsSchema, type Limits } from "../schemas.js";
import { microToUsd } from "../money.js";

export class SpendCeilingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SpendCeilingError";
  }
}

export function loadLimits(root: string, slug: string): Limits {
  const path = clientPath(root, slug, "limits.yaml");
  if (!existsSync(path)) {
    throw new SpendCeilingError(`Refused: ${path} is missing. No write was sent to X.`);
  }
  const parsed = LimitsSchema.safeParse(readYaml(path));
  if (!parsed.success) {
    throw new SpendCeilingError(
      `Refused: ${path} is missing max_daily_budget_usd or max_total_budget_usd. No write was sent to X.`,
    );
  }
  return parsed.data;
}

function asUsd(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value > 1000 ? microToUsd(value) : value;
  }
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    const n = Number(value);
    return n > 1000 ? microToUsd(n) : n;
  }
  return undefined;
}

export function extractBudgets(payload: Record<string, unknown>): {
  dailyUsd?: number;
  totalUsd?: number;
} {
  const dailyUsd =
    asUsd(payload.daily_budget_usd) ??
    asUsd(payload.daily_budget_amount_local_micro) ??
    asUsd(payload.daily_budget);
  const totalUsd =
    asUsd(payload.total_budget_usd) ??
    asUsd(payload.total_budget_amount_local_micro) ??
    asUsd(payload.total_budget);
  return { dailyUsd, totalUsd };
}

export function enforceSpendCeiling(
  root: string,
  slug: string,
  tool: string,
  payload: Record<string, unknown>,
): Limits {
  const limits = loadLimits(root, slug);
  const { dailyUsd, totalUsd } = extractBudgets(payload);
  if (dailyUsd !== undefined && dailyUsd > limits.max_daily_budget_usd) {
    throw new SpendCeilingError(
      `Refused: ${tool} daily budget $${dailyUsd} exceeds max_daily_budget_usd $${limits.max_daily_budget_usd}. No write was sent to X.`,
    );
  }
  if (totalUsd !== undefined && totalUsd > limits.max_total_budget_usd) {
    throw new SpendCeilingError(
      `Refused: ${tool} total budget $${totalUsd} exceeds max_total_budget_usd $${limits.max_total_budget_usd}. No write was sent to X.`,
    );
  }
  return limits;
}

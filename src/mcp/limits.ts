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

const DAILY_BUDGET_FIELDS = ["daily_budget_usd", "daily_budget_amount_local_micro", "daily_budget"] as const;
const TOTAL_BUDGET_FIELDS = ["total_budget_usd", "total_budget_amount_local_micro", "total_budget"] as const;

function parseBudgetNumber(field: string, value: unknown): number {
  let parsed: number | undefined;
  if (typeof value === "number") {
    parsed = value;
  } else if (typeof value === "string" && value.trim() !== "") {
    parsed = Number(value);
  }
  if (parsed === undefined || !Number.isFinite(parsed) || parsed < 0) {
    throw new SpendCeilingError(`Refused: ${field} is not a valid budget. No write was sent to X.`);
  }
  return parsed;
}

function budgetFieldToUsd(field: string, value: unknown): number {
  const amount = parseBudgetNumber(field, value);
  if (field.endsWith("_usd")) return amount;
  if (field.endsWith("_local_micro")) return microToUsd(amount);
  throw new SpendCeilingError(
    `Refused: ${field} budget unit is unclear. No write was sent to X.`,
  );
}

function largestBudgetUsd(payload: Record<string, unknown>, fields: readonly string[]): number | undefined {
  let largest: number | undefined;
  for (const field of fields) {
    if (!Object.prototype.hasOwnProperty.call(payload, field) || payload[field] === undefined) {
      continue;
    }
    const usd = budgetFieldToUsd(field, payload[field]);
    largest = largest === undefined ? usd : Math.max(largest, usd);
  }
  return largest;
}

export function extractBudgets(payload: Record<string, unknown>): {
  dailyUsd?: number;
  totalUsd?: number;
} {
  return {
    dailyUsd: largestBudgetUsd(payload, DAILY_BUDGET_FIELDS),
    totalUsd: largestBudgetUsd(payload, TOTAL_BUDGET_FIELDS),
  };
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

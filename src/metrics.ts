import { readFileSync } from "node:fs";
import type { MetricsMap } from "./schemas.js";

const PII_COLUMNS = ["email", "phone", "name", "full_name", "first_name", "last_name", "address", "phone_number"];

export type NormalizedMetricRow = {
  date: string;
  campaign?: string;
  ad_group?: string;
  utm_campaign?: string;
  utm_content?: string;
  outcomes: Record<string, number>;
  revenue?: number;
};

export type ImportResult = {
  rows: NormalizedMetricRow[];
  droppedColumns: string[];
  refused: boolean;
  reason?: string;
};

function parseCsv(text: string): { headers: string[]; records: Record<string, string>[] } {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length === 0) return { headers: [], records: [] };
  const headers = splitCsvLine(lines[0]).map((header) => header.trim());
  const records = lines.slice(1).map((line) => {
    const cols = splitCsvLine(line);
    const row: Record<string, string> = {};
    headers.forEach((header, index) => {
      row[header] = cols[index] ?? "";
    });
    return row;
  });
  return { headers, records };
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      quoted = !quoted;
    } else if (ch === "," && !quoted) {
      out.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  out.push(current);
  return out;
}

export function importMetricsCsv(csvText: string, map: MetricsMap, options?: { refusePii?: boolean }): ImportResult {
  const { headers, records } = parseCsv(csvText);
  const droppedColumns = headers.filter((header) => PII_COLUMNS.includes(header.trim().toLowerCase()));
  if (options?.refusePii && droppedColumns.length > 0) {
    return {
      rows: [],
      droppedColumns,
      refused: true,
      reason: `CSV contains PII columns: ${droppedColumns.join(", ")}`,
    };
  }

  const rows: NormalizedMetricRow[] = records.map((record) => {
    const outcomes: Record<string, number> = {};
    for (const column of map.outcome_columns) {
      outcomes[column] = Number(record[column] || 0);
    }
    return {
      date: record[map.date_column],
      campaign: map.campaign_column ? record[map.campaign_column] : undefined,
      ad_group: map.ad_group_column ? record[map.ad_group_column] : undefined,
      utm_campaign: map.utm_campaign_column ? record[map.utm_campaign_column] : undefined,
      utm_content: map.utm_content_column ? record[map.utm_content_column] : undefined,
      outcomes,
      revenue: map.revenue_column ? Number(record[map.revenue_column] || 0) : undefined,
    };
  });

  return { rows, droppedColumns, refused: false };
}

export function importMetricsFile(path: string, map: MetricsMap, options?: { refusePii?: boolean }): ImportResult {
  return importMetricsCsv(readFileSync(path, "utf8"), map, options);
}

export function sumOutcomes(rows: NormalizedMetricRow[], metric: string): number {
  return rows.reduce((sum, row) => sum + (row.outcomes[metric] ?? 0), 0);
}

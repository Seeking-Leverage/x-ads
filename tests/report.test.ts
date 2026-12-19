import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reportingLag, runReport, type XReportFixture } from "../src/report.js";
import { importMetricsCsv, importMetricsFile } from "../src/metrics.js";
import { loadClient } from "../src/client.js";
import { writeJson } from "../src/io.js";
import { clientPath } from "../src/paths.js";
import { createMockTransport } from "../src/mcp/mock.js";
import { ROOT } from "./helpers.js";

describe("report and metrics", () => {
  it("flags reporting lag windows", () => {
    const now = new Date("2026-12-18T12:00:00Z");
    expect(reportingLag("2026-12-18", now).messages.some((m) => m.includes("24 hours"))).toBe(true);
    expect(reportingLag("2026-12-16", now).messages.some((m) => m.includes("3 days"))).toBe(true);
    expect(reportingLag("2026-12-10", now).messages.some((m) => m.includes("14 days"))).toBe(true);
    expect(reportingLag("2026-11-01", now).messages).toHaveLength(0);
  });

  it("imports the sample CSV, joins a fixture report, and separates metrics", async () => {
    const client = loadClient(ROOT, "acme-corp");
    const imported = importMetricsFile(
      clientPath(ROOT, "acme-corp", "business-metrics", "sample-metrics.csv"),
      client.metricsMap!,
    );
    expect(imported.rows.length).toBeGreaterThan(0);
    writeJson(clientPath(ROOT, "acme-corp", "business-metrics", "imported.json"), { rows: imported.rows });

    const fixture = JSON.parse(readFileSync(join(ROOT, "tests/fixtures/x-report.json"), "utf8")) as XReportFixture;
    const transport = createMockTransport({ endpoint: "https://ads-api.x.com/mcp?read_only=true" });
    const report = await runReport(ROOT, "acme-corp", {
      from: "2026-11-01",
      to: "2026-11-14",
      fixture,
      transport,
      now: new Date("2026-12-18T12:00:00Z"),
    });
    expect(report.json.endpoint).toContain("read_only=true");
    expect(report.markdown).toContain("Link Clicks");
    expect(report.markdown).toContain("Site Visits");
    expect(report.markdown).toContain("optimization_metric");
    expect(report.markdown).toContain("success_metric");
    expect(report.markdown).toContain("link_clicks");
    expect(report.markdown).toContain("qualified_leads");
    expect((report.json.optimization_metric as { source: string }).source).toBe("x");
    expect((report.json.success_metric as { source: string }).source).toBe("business");
    expect(report.markdown).toContain("Hypothesis slices");
    expect(report.markdown).toContain("h-interest-devtools");
    expect(report.markdown).toContain("h-keyword-analytics");
    const slices = report.json.slices as Array<{ line_item_id: string; business: { success_metric: number } }>;
    expect(slices.find((slice) => slice.line_item_id === "li-interest-devtools")?.business.success_metric).toBe(5);
    expect(slices.find((slice) => slice.line_item_id === "li-keyword-analytics")?.business.success_metric).toBe(1);
  });

  it("filters hypothesis slices and extra business metrics", async () => {
    const client = loadClient(ROOT, "acme-corp");
    const imported = importMetricsFile(
      clientPath(ROOT, "acme-corp", "business-metrics", "sample-metrics.csv"),
      client.metricsMap!,
    );
    writeJson(clientPath(ROOT, "acme-corp", "business-metrics", "imported.json"), { rows: imported.rows });
    const fixture = JSON.parse(readFileSync(join(ROOT, "tests/fixtures/x-report.json"), "utf8")) as XReportFixture;
    const report = await runReport(ROOT, "acme-corp", {
      from: "2026-11-01",
      to: "2026-11-14",
      fixture,
      by: "line_item",
      lineItem: "li-interest-devtools",
      metrics: ["paid_conversions", "revenue"],
      now: new Date("2026-12-18T12:00:00Z"),
    });
    const slices = report.json.slices as Array<{ line_item_id: string }>;
    expect(slices).toHaveLength(1);
    expect(slices[0]?.line_item_id).toBe("li-interest-devtools");
    expect(report.markdown).toContain("paid_conversions");
    expect(report.markdown).toContain("revenue");
    expect((report.json.success_metric as { value: number }).value).toBe(5);
  });

  it("strips or refuses PII columns", () => {
    const client = loadClient(ROOT, "acme-corp");
    const csv = [
      "date,campaign_id,ad_group_id,utm_campaign,utm_content,qualified_leads,paid_conversions,revenue_usd,email,phone,name",
      `2026-11-02,sandbox-website-clicks-us,li-interest-devtools,sandbox-website-clicks-us,li-interest-devtools,3,1,120,lead@example.com,${["555", "010", "0123"].join("-")},Pat Example`,
    ].join("\n");
    const stripped = importMetricsCsv(csv, client.metricsMap!);
    expect(stripped.droppedColumns).toEqual(expect.arrayContaining(["email", "phone", "name"]));
    expect(JSON.stringify(stripped.rows)).not.toContain("lead@example.com");
    const refused = importMetricsCsv(csv, client.metricsMap!, { refusePii: true });
    expect(refused.refused).toBe(true);
  });
});

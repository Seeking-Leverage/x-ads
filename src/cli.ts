#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { repoRoot, clientPath } from "./paths.js";
import { parseArgs } from "./args.js";
import { formatFindings, hasErrors } from "./findings.js";
import { runCheck } from "./check/index.js";
import { runLaunch } from "./launch.js";
import { runActivate } from "./activate.js";
import { runDelete } from "./delete.js";
import { runReport, type XReportFixture } from "./report.js";
import { importMetricsFile } from "./metrics.js";
import { loadClient } from "./client.js";
import { writeJson } from "./io.js";
import { logLearning, parseLearningFlags } from "./learnings.js";
import { buildNextDraft } from "./next-draft.js";
import { runHygiene } from "./hygiene.js";

function usage(): never {
  process.stderr.write(`Usage:
  bin/check <client> [--offline] [--campaign campaign.yaml]
  bin/launch <client> [--dry-run]
  bin/activate <client> [--dry-run]
  bin/delete <client> --tool <delete_tool> [--dry-run] [tool flags]
  bin/report <client> --from YYYY-MM-DD --to YYYY-MM-DD [--fixture path] [--by hypothesis|line_item|campaign|placement|account] [--campaign id] [--line-item id] [--metrics a,b]
  bin/import-metrics <client> --csv <path> [--refuse-pii]
  bin/log-learning <client> --hypothesis-id ... 
  bin/next-draft <client>
  bin/hygiene-check
`);
  process.exit(1);
}

async function main(): Promise<void> {
  const [, , command, ...rest] = process.argv;
  const { flags, positionals } = parseArgs(rest);
  const root = repoRoot();

  if (command === "check") {
    const slug = positionals[0];
    if (!slug) usage();
    const { findings } = await runCheck(root, slug, {
      offline: Boolean(flags.offline),
      campaignFile: typeof flags.campaign === "string" ? flags.campaign : "campaign.yaml",
    });
    process.stdout.write(`${formatFindings(findings)}\n`);
    process.exit(hasErrors(findings) ? 1 : 0);
  }

  if (command === "launch") {
    const slug = positionals[0];
    if (!slug) usage();
    const dryRun = Boolean(flags["dry-run"]);
    const result = await runLaunch(root, slug, { dryRun, offlineCheck: dryRun || Boolean(flags.offline) });
    process.stdout.write(
      `${result.dryRun ? "Dry run complete" : "Draft launch complete"}: ${result.planned.length} tool call(s).\n`,
    );
    return;
  }

  if (command === "activate") {
    const slug = positionals[0];
    if (!slug) usage();
    const dryRun = Boolean(flags["dry-run"]);
    const result = await runActivate(root, slug, { dryRun, offlineCheck: dryRun || Boolean(flags.offline) });
    process.stdout.write(
      `${result.dryRun ? "Dry run complete" : "Activation complete"}: ${result.planned.length} tool call(s).\n`,
    );
    return;
  }

  if (command === "delete") {
    const slug = positionals[0];
    const tool = typeof flags.tool === "string" ? flags.tool : positionals[1];
    if (!slug || !tool) usage();
    const payload: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(flags)) {
      if (key === "dry-run" || key === "tool" || key === "offline") continue;
      payload[key.replaceAll("-", "_")] = value;
    }
    const dryRun = Boolean(flags["dry-run"]);
    const result = await runDelete(root, slug, { dryRun, tool, payload });
    process.stdout.write(
      `${result.dryRun ? "Dry run complete" : "Delete complete"}: ${result.planned.length} tool call(s).\n`,
    );
    return;
  }

  if (command === "report") {
    const slug = positionals[0];
    if (!slug || typeof flags.from !== "string" || typeof flags.to !== "string") usage();
    const fixture =
      typeof flags.fixture === "string" ? (JSON.parse(readFileSync(flags.fixture, "utf8")) as XReportFixture) : undefined;
    const report = await runReport(root, slug, {
      from: flags.from,
      to: flags.to,
      fixture,
      by: typeof flags.by === "string" ? flags.by : undefined,
      campaign: typeof flags.campaign === "string" ? flags.campaign : undefined,
      lineItem: typeof flags["line-item"] === "string" ? flags["line-item"] : undefined,
      metrics: typeof flags.metrics === "string" ? flags.metrics.split(",").map((item) => item.trim()).filter(Boolean) : undefined,
    });
    process.stdout.write(`${report.markdown}\n`);
    return;
  }

  if (command === "import-metrics") {
    const slug = positionals[0];
    if (!slug) usage();
    const client = loadClient(root, slug);
    if (!client.metricsMap) throw new Error("metrics-map.yaml is missing");
    const csvPath =
      typeof flags.csv === "string"
        ? flags.csv
        : clientPath(root, slug, "business-metrics", "sample-metrics.csv");
    const imported = importMetricsFile(csvPath, client.metricsMap, { refusePii: Boolean(flags["refuse-pii"]) });
    if (imported.refused) {
      process.stderr.write(`${imported.reason}\n`);
      process.exit(1);
    }
    if (imported.droppedColumns.length > 0) {
      process.stdout.write(`Dropped PII columns: ${imported.droppedColumns.join(", ")}\n`);
    }
    writeJson(clientPath(root, slug, "business-metrics", "imported.json"), { rows: imported.rows });
    process.stdout.write(`Imported ${imported.rows.length} row(s).\n`);
    return;
  }

  if (command === "log-learning") {
    const slug = positionals[0];
    if (!slug) usage();
    const entry = parseLearningFlags({
      hypothesis_id: flags["hypothesis-id"] as string,
      from: flags.from as string,
      to: flags.to as string,
      settled_status: flags["settled-status"] as string,
      role: flags.role as string,
      variable_tested: flags["variable-tested"] as string,
      targeting_type: flags["targeting-type"] as string,
      creative_angle: flags["creative-angle"] as string,
      outcome: flags.outcome as string,
      optimization_result: flags["optimization-result"] as string,
      business_result: flags["business-result"] as string,
      takeaway: flags.takeaway as string,
      next_step: flags["next-step"] as string,
    });
    logLearning(root, slug, entry);
    process.stdout.write(`Logged ${entry.hypothesis_id} to learnings.yaml\n`);
    return;
  }

  if (command === "next-draft") {
    const slug = positionals[0];
    if (!slug) usage();
    buildNextDraft(root, slug);
    process.stdout.write(`Wrote clients/${slug}/campaign.next.yaml. Review it, merge into campaign.yaml, then run bin/check.\n`);
    return;
  }

  if (command === "hygiene-check") {
    const findings = runHygiene(root);
    if (findings.length === 0) {
      process.stdout.write("hygiene-check: clean\n");
      return;
    }
    for (const finding of findings) {
      process.stdout.write(`${finding.file}:${finding.line}: ${finding.message}\n`);
    }
    process.exit(1);
  }

  usage();
}

main().catch((error) => {
  process.stderr.write(`${(error as Error).message}\n`);
  process.exit(1);
});

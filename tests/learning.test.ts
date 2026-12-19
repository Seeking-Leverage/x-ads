import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { logLearning } from "../src/learnings.js";
import { buildNextDraft } from "../src/next-draft.js";
import { runCheck } from "../src/check/index.js";
import { hasErrors } from "../src/findings.js";
import { LearningEntrySchema } from "../src/schemas.js";
import { makeTempClient } from "./helpers.js";

describe("learning loop", () => {
  it("writes a schema-valid learning and a next draft that passes check", async () => {
    const temp = makeTempClient();
    const entry = logLearning(temp.root, temp.slug, {
      hypothesis_id: "h-keyword-analytics",
      date_window: { from: "2026-11-01", to: "2026-11-14" },
      settled_status: "settled",
      role: "sandbox",
      variable_tested: "targeting",
      targeting_type: "keyword",
      creative_angle: "reporting",
      outcome: "inconclusive",
      optimization_result: "Link clicks were close to the interest line item.",
      business_result: "Qualified leads were too few to call.",
      takeaway: "Repeat the keyword test after the lag window.",
      next_step: "Keep location fixed and isolate keywords again.",
    });
    expect(LearningEntrySchema.parse(entry).hypothesis_id).toBe("h-keyword-analytics");
    const saved = parseYaml(readFileSync(join(temp.dir, "learnings.yaml"), "utf8")) as {
      learnings: Array<{ hypothesis_id: string }>;
    };
    expect(saved.learnings.some((row) => row.hypothesis_id === "h-keyword-analytics")).toBe(true);

    buildNextDraft(temp.root, temp.slug);
    const { findings } = await runCheck(temp.root, temp.slug, {
      offline: true,
      campaignFile: "campaign.next.yaml",
    });
    expect(hasErrors(findings), findings.map((f) => f.message).join("\n")).toBe(false);
  });
});

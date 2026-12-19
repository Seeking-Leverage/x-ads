import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runCheck } from "../src/check/index.js";
import { hasErrors } from "../src/findings.js";
import { ROOT, makeTempClient, mutateCampaign } from "./helpers.js";

describe("bin/check", () => {
  it("passes the sample client offline", async () => {
    const { findings } = await runCheck(ROOT, "acme-corp", { offline: true });
    expect(hasErrors(findings), findings.map((f) => f.message).join("\n")).toBe(false);
  });

  it("catches a missing limits.yaml", async () => {
    const temp = makeTempClient();
    rmSync(join(temp.dir, "limits.yaml"));
    const { findings } = await runCheck(temp.root, temp.slug, { offline: true });
    expect(findings.some((f) => f.code === "LIMITS_MISSING")).toBe(true);
  });

  it("catches a daily budget over the ceiling", async () => {
    const temp = makeTempClient();
    mutateCampaign(temp.dir, (doc) => {
      doc.campaigns[0].daily_budget_usd = 999;
    });
    const { findings } = await runCheck(temp.root, temp.slug, { offline: true });
    expect(findings.some((f) => f.code === "BUDGET_DAILY_CEILING")).toBe(true);
  });

  it("catches a line item budget above the campaign budget", async () => {
    const temp = makeTempClient();
    mutateCampaign(temp.dir, (doc) => {
      doc.campaigns[0].line_items[0].daily_budget_usd = 25;
    });
    const { findings } = await runCheck(temp.root, temp.slug, { offline: true });
    expect(findings.some((f) => f.code === "LINE_ITEM_DAILY_OVER_CAMPAIGN")).toBe(true);
  });

  it("catches mixed objectives", async () => {
    const temp = makeTempClient();
    mutateCampaign(temp.dir, (doc) => {
      doc.campaigns[0].line_items[1].objective = "ENGAGEMENTS";
    });
    const { findings } = await runCheck(temp.root, temp.slug, { offline: true });
    expect(findings.some((f) => f.code === "MIXED_OBJECTIVES" || f.code === "OBJECTIVE_MISMATCH")).toBe(true);
  });

  it("rejects PUBLISHER_NETWORK without opt-in", async () => {
    const temp = makeTempClient();
    mutateCampaign(temp.dir, (doc) => {
      doc.campaigns[0].line_items[0].placements = ["PUBLISHER_NETWORK"];
    });
    const { findings } = await runCheck(temp.root, temp.slug, { offline: true });
    expect(findings.some((f) => f.code === "PUBLISHER_NETWORK")).toBe(true);
  });

  it("rejects TWITTER_SEARCH without keywords", async () => {
    const temp = makeTempClient();
    mutateCampaign(temp.dir, (doc) => {
      doc.campaigns[0].line_items[1].targeting.keywords = [];
    });
    const { findings } = await runCheck(temp.root, temp.slug, { offline: true });
    expect(findings.some((f) => f.code === "SEARCH_KEYWORDS")).toBe(true);
  });

  it("rejects WEBSITE_CONVERSIONS without a web event tag", async () => {
    const temp = makeTempClient();
    mutateCampaign(temp.dir, (doc) => {
      doc.campaigns[0].line_items[0].goal = "WEBSITE_CONVERSIONS";
      delete doc.campaigns[0].line_items[0].primary_web_event_tag;
    });
    const { findings } = await runCheck(temp.root, temp.slug, { offline: true });
    expect(findings.some((f) => f.code === "WEB_EVENT_TAG")).toBe(true);
  });

  it("rejects a destination URL that redirects", async () => {
    const temp = makeTempClient();
    const { findings } = await runCheck(temp.root, temp.slug, {
      offline: false,
      urlChecker: async (url) => ({ url, status: 301, redirected: true, finalUrl: "https://example.com/next" }),
    });
    expect(findings.some((f) => f.code === "URL_REDIRECT")).toBe(true);
  });

  it("rejects hand-written UTM parameters", async () => {
    const temp = makeTempClient();
    mutateCampaign(temp.dir, (doc) => {
      doc.campaigns[0].line_items[0].creatives[0].destination_url = "https://example.com/workflow?utm_source=x";
    });
    const { findings } = await runCheck(temp.root, temp.slug, { offline: true });
    expect(findings.some((f) => f.code === "HANDWRITTEN_UTM")).toBe(true);
  });

  it("rejects post copy over 280 characters", async () => {
    const temp = makeTempClient();
    mutateCampaign(temp.dir, (doc) => {
      doc.campaigns[0].line_items[0].creatives[0].text = "x".repeat(281);
    });
    const { findings } = await runCheck(temp.root, temp.slug, { offline: true });
    expect(findings.some((f) => f.code === "COPY_TOO_LONG")).toBe(true);
  });

  it("rejects a custom audience and its lookalike on the same ad group", async () => {
    const temp = makeTempClient();
    mutateCampaign(temp.dir, (doc) => {
      doc.campaigns[0].line_items[0].targeting.custom_audiences = [
        { id: "aud_seed", matched_users_active_90d: 150 },
      ];
      doc.campaigns[0].line_items[0].targeting.lookalikes = [
        { id: "aud_lal", source_audience_id: "aud_seed" },
      ];
    });
    const { findings } = await runCheck(temp.root, temp.slug, { offline: true });
    expect(findings.some((f) => f.code === "AUDIENCE_AND_LOOKALIKE")).toBe(true);
  });

  it("rejects winners as a campaign role", async () => {
    const temp = makeTempClient();
    mutateCampaign(temp.dir, (doc) => {
      doc.campaigns[0].role = "winners";
    });
    const { findings } = await runCheck(temp.root, temp.slug, { offline: true });
    expect(findings.some((f) => f.code === "ROLE_WINNERS")).toBe(true);
  });
});

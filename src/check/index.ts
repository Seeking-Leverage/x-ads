import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadClient, type LoadedClient } from "../client.js";
import { error, warning, type Finding } from "../findings.js";
import { hasHandwrittenUtm } from "../utm.js";
import { inspectImage, postCopyLength } from "./creatives.js";
import { validPlacements } from "./placements.js";
import { liveUrlChecker, type UrlChecker } from "./urls.js";
import type { Campaign, LineItem } from "../schemas.js";

export type CheckOptions = {
  offline?: boolean;
  urlChecker?: UrlChecker;
  eventStatus?: Record<string, string>;
  campaignFile?: string;
};

function targetingSignature(item: LineItem): string {
  return JSON.stringify({
    locations: [...(item.targeting.locations ?? [])].sort(),
    interests: [...(item.targeting.interests ?? [])].sort(),
    keywords: [...(item.targeting.keywords ?? [])].sort(),
    audiences: (item.targeting.custom_audiences ?? []).map((audience) => audience.id).sort(),
  });
}

function checkCampaign(client: LoadedClient, campaign: Campaign, findings: Finding[]): void {
  const prefix = `campaigns.${campaign.id}`;
  if (campaign.role === "winners") {
    findings.push(error("ROLE_WINNERS", `Campaign role "winners" is not allowed. Use "scaling".`, prefix));
  } else if (campaign.role !== "sandbox" && campaign.role !== "scaling") {
    findings.push(error("ROLE_INVALID", `Campaign role must be sandbox or scaling.`, prefix));
  }

  if (client.limits) {
    if (campaign.daily_budget_usd > client.limits.max_daily_budget_usd) {
      findings.push(
        error(
          "BUDGET_DAILY_CEILING",
          `Campaign daily budget $${campaign.daily_budget_usd} exceeds ceiling $${client.limits.max_daily_budget_usd}.`,
          prefix,
        ),
      );
    }
    if (campaign.total_budget_usd > client.limits.max_total_budget_usd) {
      findings.push(
        error(
          "BUDGET_TOTAL_CEILING",
          `Campaign total budget $${campaign.total_budget_usd} exceeds ceiling $${client.limits.max_total_budget_usd}.`,
          prefix,
        ),
      );
    }
  }

  const objectives = new Set(campaign.line_items.map((item) => item.objective));
  if (objectives.size > 1) {
    findings.push(error("MIXED_OBJECTIVES", `All line items in a campaign must share one objective.`, prefix));
  }
  if (![...objectives].every((objective) => objective === campaign.objective)) {
    findings.push(
      error("OBJECTIVE_MISMATCH", `Line item objective must match campaign objective ${campaign.objective}.`, prefix),
    );
  }

  const signatures = new Map<string, string[]>();
  for (const item of campaign.line_items) {
    checkLineItem(client, campaign, item, findings);
    const sig = targetingSignature(item);
    signatures.set(sig, [...(signatures.get(sig) ?? []), item.id]);
  }
  if (campaign.role === "sandbox") {
    for (const ids of signatures.values()) {
      if (ids.length > 1) {
        findings.push(
          warning(
            "SANDBOX_OVERLAP",
            `Sandbox line items ${ids.join(", ")} share the same targeting. Isolate one targeting or creative variable per line item.`,
            prefix,
          ),
        );
      }
    }
  }
}

function checkLineItem(client: LoadedClient, campaign: Campaign, item: LineItem, findings: Finding[]): void {
  const prefix = `campaigns.${campaign.id}.line_items.${item.id}`;

  if (item.daily_budget_usd > campaign.daily_budget_usd) {
    findings.push(
      error(
        "LINE_ITEM_DAILY_OVER_CAMPAIGN",
        `Line item daily budget $${item.daily_budget_usd} exceeds campaign daily budget $${campaign.daily_budget_usd}.`,
        prefix,
      ),
    );
  }
  if (item.total_budget_usd > campaign.total_budget_usd) {
    findings.push(
      error(
        "LINE_ITEM_TOTAL_OVER_CAMPAIGN",
        `Line item total budget $${item.total_budget_usd} exceeds campaign total budget $${campaign.total_budget_usd}.`,
        prefix,
      ),
    );
  }
  if (client.limits && item.daily_budget_usd > client.limits.max_daily_budget_usd) {
    findings.push(
      error(
        "BUDGET_DAILY_CEILING",
        `Line item daily budget $${item.daily_budget_usd} exceeds ceiling $${client.limits.max_daily_budget_usd}.`,
        prefix,
      ),
    );
  }

  const allowed = validPlacements(item.product_type, item.objective);
  for (const placement of item.placements) {
    if (!allowed.includes(placement)) {
      findings.push(
        error("PLACEMENT_INVALID", `Placement ${placement} is not valid for ${item.objective} / ${item.product_type}.`, prefix),
      );
    }
  }
  if (item.placements.length === 1 && item.placements[0] === "TWITTER_PROFILE") {
    findings.push(error("PLACEMENT_PROFILE_ONLY", `TWITTER_PROFILE cannot be the only placement.`, prefix));
  }
  if (item.objective === "REACH" && !item.placements.includes("TWITTER_TIMELINE") && !item.placements.includes("ALL_ON_TWITTER")) {
    findings.push(error("PLACEMENT_REACH", `REACH requires TWITTER_TIMELINE or ALL_ON_TWITTER.`, prefix));
  }
  if (item.placements.includes("TWITTER_SEARCH") && !(item.targeting.keywords && item.targeting.keywords.length > 0)) {
    findings.push(error("SEARCH_KEYWORDS", `TWITTER_SEARCH requires keyword targeting.`, prefix));
  }
  if (item.placements.includes("PUBLISHER_NETWORK") && !campaign.allow_publisher_network) {
    findings.push(
      error(
        "PUBLISHER_NETWORK",
        `PUBLISHER_NETWORK is rejected unless allow_publisher_network: true is set on the campaign.`,
        prefix,
      ),
    );
  }
  if (item.placements.includes("PUBLISHER_NETWORK") && campaign.allow_publisher_network && !item.advertiser_domain) {
    findings.push(error("PUBLISHER_DOMAIN", `PUBLISHER_NETWORK requires advertiser_domain.`, prefix));
  }

  const goal = item.goal;
  if (campaign.objective === "WEBSITE_CLICKS" && goal === "WEBSITE_CONVERSIONS") {
    if (!item.primary_web_event_tag) {
      findings.push(error("WEB_EVENT_TAG", `WEBSITE_CONVERSIONS requires primary_web_event_tag.`, prefix));
    }
  }
  if (goal === "WEBSITE_CONVERSIONS" && !item.primary_web_event_tag) {
    findings.push(error("WEB_EVENT_TAG", `WEBSITE_CONVERSIONS requires primary_web_event_tag.`, prefix));
  }

  if (!item.targeting.locations || item.targeting.locations.length === 0) {
    findings.push(
      error("TARGETING_WORLDWIDE", `Location targeting is empty. X serves worldwide by default.`, prefix),
    );
  }

  const audiences = item.targeting.custom_audiences ?? [];
  const lookalikes = item.targeting.lookalikes ?? [];
  for (const lookalike of lookalikes) {
    if (lookalike.exclude) {
      findings.push(error("LOOKALIKE_EXCLUDE", `Lookalike audiences cannot be excluded.`, prefix));
    }
    if (audiences.some((audience) => audience.id === lookalike.source_audience_id && !audience.exclude)) {
      findings.push(
        error(
          "AUDIENCE_AND_LOOKALIKE",
          `Cannot target a custom audience and its lookalike on the same ad group.`,
          prefix,
        ),
      );
    }
  }
  for (const audience of audiences) {
    if (audience.lookalike_of && audiences.some((other) => other.id === audience.lookalike_of && !other.exclude)) {
      findings.push(
        error(
          "AUDIENCE_AND_LOOKALIKE",
          `Cannot target a custom audience and its lookalike on the same ad group.`,
          prefix,
        ),
      );
    }
    if (audience.exclude && audience.lookalike_of) {
      findings.push(error("LOOKALIKE_EXCLUDE", `Lookalike audiences cannot be excluded.`, prefix));
    }
    if (audience.matched_users_active_90d !== undefined && audience.matched_users_active_90d < 100) {
      findings.push(
        error(
          "AUDIENCE_TOO_SMALL",
          `Custom list audiences must match at least 100 users active in the past 90 days.`,
          prefix,
        ),
      );
    } else if (audience.matched_users_active_90d === undefined) {
      findings.push(
        warning(
          "AUDIENCE_SIZE_NOTE",
          `Custom audience ${audience.id} should note >= 100 matched users active in the past 90 days.`,
          prefix,
        ),
      );
    }
  }

  if (campaign.role === "sandbox" && !item.hypothesis) {
    findings.push(error("HYPOTHESIS_REQUIRED", `Every Sandbox ad group must include a hypothesis block.`, prefix));
  }

  if (item.creatives.length < 3 || item.creatives.length > 5) {
    findings.push(
      warning(
        "CREATIVE_ROTATION",
        `X recommends 3-5 creative options in rotation per test group. Found ${item.creatives.length}.`,
        prefix,
      ),
    );
  }

  for (const creative of item.creatives) {
    const cpath = `${prefix}.creatives.${creative.id}`;
    const length = postCopyLength(creative.text);
    if (length > 280) {
      findings.push(error("COPY_TOO_LONG", `Post copy is ${length} characters; max is 280 (URLs count as 23).`, cpath));
    }
    if (creative.card_headline) {
      if (creative.card_headline.length > 70) {
        findings.push(error("HEADLINE_TOO_LONG", `Website card headline exceeds 70 characters.`, cpath));
      } else if (creative.card_headline.length > 50) {
        findings.push(warning("HEADLINE_MOBILE", `Website card headline is over 50 characters and may truncate on mobile.`, cpath));
      }
    }
    if (hasHandwrittenUtm(creative.destination_url)) {
      findings.push(
        error("HANDWRITTEN_UTM", `Remove hand-written UTM parameters. The harness appends standardized UTMs.`, cpath),
      );
    }
    if (creative.image) {
      const imagePath = join(client.dir, creative.image);
      const inspected = inspectImage(imagePath);
      for (const message of inspected.errors) findings.push(error("IMAGE_SPEC", message, cpath));
      for (const message of inspected.warnings) findings.push(warning("IMAGE_SPEC", message, cpath));
    }
    if (creative.video) {
      const videoPath = join(client.dir, creative.video);
      if (!existsSync(videoPath)) {
        findings.push(error("VIDEO_MISSING", `Video file is missing: ${creative.video}`, cpath));
      }
      const duration = creative.video_duration_seconds;
      if (duration === undefined) {
        findings.push(warning("VIDEO_DURATION_UNKNOWN", `Set video_duration_seconds so duration can be checked.`, cpath));
      } else if (duration > 140) {
        findings.push(error("VIDEO_TOO_LONG", `Video duration ${duration}s exceeds 140s.`, cpath));
      } else if (duration > 15) {
        findings.push(warning("VIDEO_LENGTH", `X recommends 6-15s videos with captions and branding.`, cpath));
      }
    }
  }
}

export async function runCheck(
  root: string,
  slug: string,
  options: CheckOptions = {},
): Promise<{ client: LoadedClient; findings: Finding[] }> {
  const client = loadClient(root, slug, options.campaignFile ?? "campaign.yaml");
  const findings: Finding[] = [];

  if (client.limitsError || !client.limits) {
    findings.push(error("LIMITS_MISSING", client.limitsError ?? "limits.yaml is missing"));
  }

  for (const campaign of client.campaign.campaigns) {
    checkCampaign(client, campaign, findings);
  }

  if (!options.offline) {
    const checker = options.urlChecker ?? liveUrlChecker;
    const urls = new Set<string>();
    for (const campaign of client.campaign.campaigns) {
      for (const item of campaign.line_items) {
        for (const creative of item.creatives) urls.add(creative.destination_url);
        if (item.goal === "WEBSITE_CONVERSIONS" && item.primary_web_event_tag) {
          const status = options.eventStatus?.[item.primary_web_event_tag];
          if (status && status !== "ACTIVE") {
            findings.push(
              error(
                "WEB_EVENT_INACTIVE",
                `Web event tag ${item.primary_web_event_tag} is ${status}, not ACTIVE.`,
                item.id,
              ),
            );
          }
        }
      }
    }
    for (const url of urls) {
      try {
        const probe = await checker(url);
        if (probe.redirected || probe.status !== 200) {
          findings.push(
            error(
              "URL_REDIRECT",
              `Destination URL must return HTTP 200 with zero redirects so twclid is not stripped: ${url} (status ${probe.status}).`,
            ),
          );
        }
      } catch (err) {
        findings.push(error("URL_UNREACHABLE", `Could not fetch ${url}: ${(err as Error).message}`));
      }
    }
  }

  return { client, findings };
}

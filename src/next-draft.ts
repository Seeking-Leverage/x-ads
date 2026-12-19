import { clientPath } from "./paths.js";
import { writeYaml } from "./io.js";
import { loadClient } from "./client.js";
import type { CampaignFile, LineItem } from "./schemas.js";

export function buildNextDraft(root: string, slug: string): CampaignFile {
  const client = loadClient(root, slug);
  const proven = client.learnings.learnings.filter((item) => item.outcome === "proven" && item.settled_status === "settled");
  const disproven = client.learnings.learnings.filter((item) => item.outcome === "disproven");
  const source = client.campaign.campaigns[0];
  const templateItem = source.line_items[0];

  const notes: string[] = [];
  for (const item of proven) {
    notes.push(`PROVEN ${item.hypothesis_id}: ${item.takeaway} Next: ${item.next_step}`);
  }
  for (const item of disproven) {
    notes.push(`DISPROVEN ${item.hypothesis_id}: do not repeat. ${item.takeaway}`);
  }

  const nextItems: LineItem[] = [];
  const provenTargeting = proven.find((item) => item.variable_tested === "targeting");
  const provenCreative = proven.find((item) => item.variable_tested === "creative");
  const isolateCreative = Boolean(provenTargeting) && !provenCreative;

  const isolated: LineItem = {
    ...templateItem,
    id: "li-next-isolated",
    name: "Next sandbox isolated test",
    hypothesis: {
      id: "h-next-isolated",
      variable_tested: isolateCreative ? "creative" : "targeting",
      statement: isolateCreative
        ? `Keep proven targeting (${provenTargeting?.targeting_type ?? provenTargeting?.hypothesis_id}) and isolate a new creative angle.`
        : "Isolate one targeting variable against the current control.",
    },
    targeting: {
      ...templateItem.targeting,
      interests: provenTargeting?.targeting_type
        ? [provenTargeting.targeting_type]
        : templateItem.targeting.interests,
    },
  };
  nextItems.push(isolated);

  const draft: CampaignFile = {
    version: client.campaign.version,
    campaigns: [
      {
        ...source,
        id: `${source.id}-next`,
        name: `${source.name} next draft`,
        role: "sandbox",
        line_items: nextItems,
      },
    ],
  };

  writeYaml(clientPath(root, slug, "campaign.next.yaml"), {
    ...draft,
    notes,
    disproven_hypothesis_ids: disproven.map((item) => item.hypothesis_id),
    proven_hypothesis_ids: proven.map((item) => item.hypothesis_id),
  });

  return draft;
}

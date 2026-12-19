import { existsSync } from "node:fs";
import { clientDir, clientPath } from "./paths.js";
import { readJson, readYaml } from "./io.js";
import {
  CampaignFileSchema,
  GoalsSchema,
  LearningsFileSchema,
  LimitsSchema,
  MetricsMapSchema,
  StateSchema,
  type CampaignFile,
  type Goals,
  type LearningsFile,
  type Limits,
  type MetricsMap,
  type State,
} from "./schemas.js";

export type LoadedClient = {
  slug: string;
  dir: string;
  limits?: Limits;
  limitsError?: string;
  goals: Goals;
  campaign: CampaignFile;
  campaignPath: string;
  state: State;
  learnings: LearningsFile;
  metricsMap?: MetricsMap;
};

export function loadLimitsFile(root: string, slug: string): { limits?: Limits; error?: string } {
  const path = clientPath(root, slug, "limits.yaml");
  if (!existsSync(path)) return { error: `limits.yaml is missing for ${slug}` };
  const parsed = LimitsSchema.safeParse(readYaml(path));
  if (!parsed.success) return { error: `limits.yaml is missing max_daily_budget_usd or max_total_budget_usd` };
  return { limits: parsed.data };
}

export function loadCampaignFile(path: string): CampaignFile {
  const parsed = CampaignFileSchema.safeParse(readYaml(path));
  if (!parsed.success) {
    throw new Error(`Invalid campaign file ${path}: ${parsed.error.message}`);
  }
  return parsed.data;
}

export function loadClient(root: string, slug: string, campaignFile = "campaign.yaml"): LoadedClient {
  const dir = clientDir(root, slug);
  if (!existsSync(dir)) {
    throw new Error(`Unknown client: ${slug}`);
  }
  const campaignPath = clientPath(root, slug, campaignFile);
  const limits = loadLimitsFile(root, slug);
  const goals = GoalsSchema.parse(readYaml(clientPath(root, slug, "goals.yaml")));
  const campaign = loadCampaignFile(campaignPath);
  const statePath = clientPath(root, slug, "state.json");
  const state = existsSync(statePath) ? StateSchema.parse(readJson(statePath)) : StateSchema.parse({});
  const learningsPath = clientPath(root, slug, "learnings.yaml");
  const learnings = existsSync(learningsPath)
    ? LearningsFileSchema.parse(readYaml(learningsPath))
    : { version: 1, learnings: [] };
  const mapPath = clientPath(root, slug, "business-metrics", "metrics-map.yaml");
  const metricsMap = existsSync(mapPath) ? MetricsMapSchema.parse(readYaml(mapPath)) : undefined;
  return {
    slug,
    dir,
    limits: limits.limits,
    limitsError: limits.error,
    goals,
    campaign,
    campaignPath,
    state,
    learnings,
    metricsMap,
  };
}

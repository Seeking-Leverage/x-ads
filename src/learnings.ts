import { clientPath } from "./paths.js";
import { writeYaml } from "./io.js";
import { loadClient } from "./client.js";
import { LearningEntrySchema, type LearningEntry } from "./schemas.js";

export function logLearning(root: string, slug: string, entry: LearningEntry): LearningEntry {
  const parsed = LearningEntrySchema.parse(entry);
  const client = loadClient(root, slug);
  const next = {
    version: client.learnings.version || 1,
    learnings: [...client.learnings.learnings.filter((item) => item.hypothesis_id !== parsed.hypothesis_id), parsed],
  };
  writeYaml(clientPath(root, slug, "learnings.yaml"), next);
  return parsed;
}

export function parseLearningFlags(args: Record<string, string | undefined>): LearningEntry {
  return LearningEntrySchema.parse({
    hypothesis_id: args.hypothesis_id,
    date_window: { from: args.from, to: args.to },
    settled_status: args.settled_status,
    role: args.role,
    variable_tested: args.variable_tested,
    targeting_type: args.targeting_type,
    creative_angle: args.creative_angle,
    outcome: args.outcome,
    optimization_result: args.optimization_result,
    business_result: args.business_result,
    takeaway: args.takeaway,
    next_step: args.next_step,
  });
}

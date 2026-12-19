import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { repoRoot } from "../src/paths.js";

export const ROOT = repoRoot();

export function makeTempClient(): { root: string; slug: string; dir: string } {
  const root = mkdtempSync(join(tmpdir(), "x-ads-"));
  const slug = "acme-corp";
  const dir = join(root, "clients", slug);
  cpSync(join(ROOT, "clients", "acme-corp"), dir, { recursive: true });
  writeFileSync(join(root, "HARNESS.md"), "# temp\n");
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "automated-x-ads-toolkit" }));
  return { root, slug, dir };
}

export function mutateCampaign(dir: string, mutate: (doc: any) => void): void {
  const path = join(dir, "campaign.yaml");
  const doc = parseYaml(readFileSync(path, "utf8"));
  mutate(doc);
  writeFileSync(path, stringifyYaml(doc));
}

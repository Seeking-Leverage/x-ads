import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function repoRoot(start = process.cwd()): string {
  let dir = resolve(start);
  for (let i = 0; i < 8; i += 1) {
    if (existsSync(join(dir, "HARNESS.md")) && existsSync(join(dir, "package.json"))) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, "..");
}

export function clientDir(root: string, slug: string): string {
  return join(root, "clients", slug);
}

export function clientPath(root: string, slug: string, ...parts: string[]): string {
  return join(clientDir(root, slug), ...parts);
}

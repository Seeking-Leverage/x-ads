import { execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

export type HygieneFinding = { file: string; line: number; message: string };

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE = /(?<!\d)(?:\+\d{1,3}[-.\s])?(?:\(?\d{3}\)?[-.\s])\d{3}[-.\s]\d{4}(?!\d)/g;
const API_KEY = /\b(?:sk-|rk-|ghp_|xox[baprs]-|AKIA)[A-Za-z0-9_\-]{8,}\b/g;
const BEARER = /Bearer\s+[A-Za-z0-9._\-+=/]{12,}/g;
const TOKEN_ASSIGN = /\b(X_ADS_ACCESS_TOKEN|X_ADS_READ_ONLY_TOKEN|ACCESS_TOKEN|REFRESH_TOKEN)\s*[:=]\s*['"]?[A-Za-z0-9._\-]{12,}/g;
const WINNERS_ROLE = /role:\s*["']?winners["']?/i;
const REAL_ACT = /\bact_(?!0000000000)\d{6,}\b/g;
const PII_HEADER = /\b(email|phone|full_name|address)\b/i;

const SKIP_DIRS = new Set([".git", "node_modules", "dist", "coverage"]);
const TEXT_EXT = /\.(md|yaml|yml|json|ts|js|txt|csv|example|cursorrules|gitignore|toml)$/i;

function listFiles(root: string): string[] {
  try {
    const tracked = execSync("git ls-files", { cwd: root, encoding: "utf8" })
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (tracked.length > 0) return tracked.map((file) => join(root, file));
  } catch {
    // fall through to walk
  }
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      if (SKIP_DIRS.has(entry)) continue;
      const path = join(dir, entry);
      const stat = statSync(path);
      if (stat.isDirectory()) walk(path);
      else out.push(path);
    }
  };
  walk(root);
  return out;
}

export function runHygiene(root: string, extraFiles: string[] = []): HygieneFinding[] {
  const findings: HygieneFinding[] = [];
  const files = [...listFiles(root), ...extraFiles];

  for (const file of files) {
    if (!existsSync(file) || statSync(file).isDirectory()) continue;
    const rel = relative(root, file) || file;
    const base = rel.split("/").pop() ?? rel;

    if (base === ".env" || rel.endsWith("/.env")) {
      findings.push({ file: rel, line: 1, message: "Committed .env files are not allowed." });
      continue;
    }
    if (rel.includes("/logs/") && rel.endsWith(".log")) {
      findings.push({ file: rel, line: 1, message: "Committed log files are not allowed." });
    }
    if (!TEXT_EXT.test(rel) && base !== ".env.example" && base !== ".cursorrules") continue;

    const text = readFileSync(file, "utf8");
    const lines = text.split(/\r?\n/);
    lines.forEach((line, index) => {
      const lineNo = index + 1;
      if (API_KEY.test(line) || BEARER.test(line) || TOKEN_ASSIGN.test(line)) {
        findings.push({ file: rel, line: lineNo, message: "Possible API key or token." });
      }
      API_KEY.lastIndex = 0;
      BEARER.lastIndex = 0;
      TOKEN_ASSIGN.lastIndex = 0;

      const emails = line.match(EMAIL) ?? [];
      for (const email of emails) {
        if (!email.toLowerCase().endsWith("@example.com")) {
          findings.push({ file: rel, line: lineNo, message: `Non-example email address: ${email}` });
        }
      }
      if (PHONE.test(line) && !rel.endsWith("package-lock.json")) {
        findings.push({ file: rel, line: lineNo, message: "Possible phone number." });
      }
      PHONE.lastIndex = 0;
      if (REAL_ACT.test(line)) {
        findings.push({ file: rel, line: lineNo, message: "Possible real ads account id." });
      }
      REAL_ACT.lastIndex = 0;
      if (WINNERS_ROLE.test(line)) {
        findings.push({ file: rel, line: lineNo, message: 'Campaign role "winners" is not allowed; use "scaling".' });
      }
    });

    if (rel.endsWith(".csv") && PII_HEADER.test(lines[0] ?? "")) {
      findings.push({ file: rel, line: 1, message: "CSV export contains PII columns." });
    }
  }

  return findings;
}

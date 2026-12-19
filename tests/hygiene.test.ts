import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runHygiene } from "../src/hygiene.js";
import { ROOT } from "./helpers.js";

describe("hygiene-check", () => {
  it("passes on the clean repo", () => {
    expect(runHygiene(ROOT)).toEqual([]);
  });

  it("fails on a fake API key, non-example email, or real .env", () => {
    const dir = mkdtempSync(join(tmpdir(), "hygiene-"));
    const keyFile = join(dir, "leak.ts");
    const emailFile = join(dir, "contact.md");
    const envFile = join(dir, ".env");
    writeFileSync(keyFile, `const token = '${["sk", "abcdefghijklmnopqrstuvwxyz"].join("-")}';\n`);
    writeFileSync(emailFile, `Reach the owner at ops@${["acmebrand", "com"].join(".")}\n`);
    writeFileSync(envFile, `${["X_ADS_ACCESS_TOKEN", "secret-token-value"].join("=")}\n`);
    const findings = runHygiene(dir, [keyFile, emailFile, envFile]);
    expect(findings.some((f) => f.message.includes("API key") || f.message.includes("token"))).toBe(true);
    expect(findings.some((f) => f.message.includes("email"))).toBe(true);
    expect(findings.some((f) => f.message.includes(".env"))).toBe(true);
  });
});

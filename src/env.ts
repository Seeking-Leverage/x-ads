import { existsSync, readFileSync } from "node:fs";
import { clientPath } from "./paths.js";

export type ClientEnv = {
  accessToken?: string;
  readOnlyToken?: string;
  accountId?: string;
  fundingInstrumentId?: string;
};

export function loadDotEnv(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const out: Record<string, string> = {};
  for (const raw of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

export function loadClientEnv(root: string, slug: string): ClientEnv {
  const fileVars = loadDotEnv(clientPath(root, slug, ".env"));
  const merged = { ...fileVars, ...process.env };
  return {
    accessToken: merged.X_ADS_ACCESS_TOKEN || undefined,
    readOnlyToken: merged.X_ADS_READ_ONLY_TOKEN || undefined,
    accountId: merged.X_ADS_ACCOUNT_ID || undefined,
    fundingInstrumentId: merged.X_ADS_FUNDING_INSTRUMENT_ID || undefined,
  };
}

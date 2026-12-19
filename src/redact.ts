const TOKEN_KEYS = [
  "access_token",
  "refresh_token",
  "authorization",
  "Authorization",
  "X_ADS_ACCESS_TOKEN",
  "X_ADS_READ_ONLY_TOKEN",
  "client_secret",
  "token",
];

const BEARER = /Bearer\s+[A-Za-z0-9._\-+=/]+/gi;
const LONG_TOKEN = /\b(?:ya29|xox[baprs]|ghp_|sk-|rk-)[A-Za-z0-9._\-]{8,}\b/g;
const ENV_ASSIGN =
  /\b(X_ADS_ACCESS_TOKEN|X_ADS_READ_ONLY_TOKEN|ACCESS_TOKEN|REFRESH_TOKEN)\s*[:=]\s*([^\s]+)/gi;

export function redactText(input: string): string {
  return input
    .replace(BEARER, "Bearer [REDACTED]")
    .replace(LONG_TOKEN, "[REDACTED]")
    .replace(ENV_ASSIGN, "$1=[REDACTED]");
}

export function redactValue(value: unknown): unknown {
  if (typeof value === "string") return redactText(value);
  if (Array.isArray(value)) return value.map(redactValue);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (TOKEN_KEYS.some((tokenKey) => key.toLowerCase() === tokenKey.toLowerCase())) {
        out[key] = "[REDACTED]";
      } else {
        out[key] = redactValue(nested);
      }
    }
    return out;
  }
  return value;
}

export function sanitizePayload(payload: unknown): string {
  return JSON.stringify(redactValue(payload), null, 2);
}

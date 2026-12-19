const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "utm_id"];

export function hasHandwrittenUtm(url: string): boolean {
  try {
    const parsed = new URL(url);
    return UTM_KEYS.some((key) => parsed.searchParams.has(key));
  } catch {
    return /[?&]utm_/i.test(url);
  }
}

export function appendStandardUtms(
  url: string,
  parts: { campaignId: string; lineItemId: string; creativeId: string },
): string {
  const parsed = new URL(url);
  parsed.searchParams.set("utm_source", "x");
  parsed.searchParams.set("utm_medium", "paid");
  parsed.searchParams.set("utm_campaign", parts.campaignId);
  parsed.searchParams.set("utm_content", parts.lineItemId);
  parsed.searchParams.set("utm_term", parts.creativeId);
  return parsed.toString();
}

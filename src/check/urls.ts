export type UrlProbe = {
  url: string;
  status: number;
  redirected: boolean;
  finalUrl: string;
};

export type UrlChecker = (url: string) => Promise<UrlProbe>;

export async function liveUrlChecker(url: string, fetchImpl: typeof fetch = fetch): Promise<UrlProbe> {
  const response = await fetchImpl(url, { method: "GET", redirect: "manual" });
  const redirected = response.status >= 300 && response.status < 400;
  return {
    url,
    status: response.status,
    redirected,
    finalUrl: response.headers.get("location") ?? url,
  };
}

export function fixtureUrlChecker(table: Record<string, UrlProbe>): UrlChecker {
  return async (url: string) => {
    const hit = table[url];
    if (!hit) {
      return { url, status: 200, redirected: false, finalUrl: url };
    }
    return hit;
  };
}

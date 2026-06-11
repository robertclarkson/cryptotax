const BASE = "https://api.coingecko.com/api/v3";
const THROTTLE_MS = 2500; // ~24 req/min, inside CoinGecko's free tier
const BACKOFFS_MS = [10_000, 30_000, 90_000];

let lastFetchAt = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface HistoricalPrice {
  usd: number | null;
  nzd: number | null;
}

/**
 * Fetch the historical daily price for a coin on a UTC date (YYYY-MM-DD).
 * Throttled and retried with backoff on 429. Throws on permanent failure.
 */
export async function fetchHistoricalPrice(
  coinGeckoId: string,
  date: string
): Promise<HistoricalPrice> {
  const [y, m, d] = date.split("-");
  const url = `${BASE}/coins/${encodeURIComponent(coinGeckoId)}/history?date=${d}-${m}-${y}&localization=false`;

  for (let attempt = 0; ; attempt++) {
    const wait = lastFetchAt + THROTTLE_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastFetchAt = Date.now();

    const headers: Record<string, string> = { accept: "application/json" };
    const apiKey = process.env.COINGECKO_API_KEY;
    if (apiKey) headers["x-cg-demo-api-key"] = apiKey;
    const res = await fetch(url, { headers });

    if (res.status === 429) {
      if (attempt >= BACKOFFS_MS.length) {
        throw new Error(`CoinGecko rate limit persisted for ${coinGeckoId} ${date}`);
      }
      await sleep(BACKOFFS_MS[attempt]);
      continue;
    }
    if (res.status === 404) {
      throw new Error(`CoinGecko id not found: ${coinGeckoId}`);
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        "CoinGecko requires a free demo API key — get one at coingecko.com/en/api/pricing and set COINGECKO_API_KEY in .env.local"
      );
    }
    if (!res.ok) {
      throw new Error(`CoinGecko ${res.status} for ${coinGeckoId} ${date}`);
    }

    const body = (await res.json()) as {
      market_data?: { current_price?: Record<string, number> };
    };
    const prices = body.market_data?.current_price;
    return {
      usd: prices?.usd ?? null,
      nzd: prices?.nzd ?? null,
    };
  }
}

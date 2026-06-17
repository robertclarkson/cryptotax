import type { HistoricalPrice } from "./coingecko";

const THROTTLE_MS = 300; // Binance allows far more, but be polite
let lastFetchAt = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fxCache = new Map<string, number>(); // date -> USD->NZD rate (in-process)

/**
 * Keyless historical price: Binance daily kline (coin/USDT, open price at UTC
 * midnight) x frankfurter.dev ECB USD->NZD rate for the same date. Covers
 * majors (BTC, ETH, ...) without any API-key signup.
 */
// USD-pegged stablecoins have no USD market on Binance — priced at exactly $1.
// Fine for fee conversion and counterpart values; off by <1% outside depeg events.
const USD_PEGGED = new Set(["USDT", "USDC", "BUSD", "TUSD", "FDUSD", "DAI"]);

export async function fetchHistoricalPriceBinance(
  ticker: string,
  date: string
): Promise<HistoricalPrice> {
  if (USD_PEGGED.has(ticker.toUpperCase())) {
    const rate = await usdToNzdRate(date);
    return { usd: 1, nzd: rate };
  }

  const wait = lastFetchAt + THROTTLE_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastFetchAt = Date.now();

  const startTime = Date.parse(`${date}T00:00:00Z`);
  const symbol = `${ticker.toUpperCase()}USDT`;
  const url = `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=1d&startTime=${startTime}&limit=1`;
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) {
    throw new Error(`Binance ${res.status} for ${symbol} ${date}`);
  }
  const klines = (await res.json()) as [number, string][];
  if (!Array.isArray(klines) || klines.length === 0) {
    throw new Error(`No Binance kline for ${symbol} on ${date} (not listed then?)`);
  }
  const [openTime, open] = klines[0];
  // Binance returns the next available candle if the requested day predates listing
  if (openTime > startTime + 24 * 3600 * 1000) {
    throw new Error(`No Binance kline for ${symbol} on ${date} (listed later)`);
  }
  const usd = Number(open);
  if (!Number.isFinite(usd) || usd <= 0) {
    throw new Error(`Bad Binance price for ${symbol} ${date}`);
  }

  const rate = await usdToNzdRate(date);
  return { usd, nzd: usd * rate };
}

/** ECB USD->NZD reference rate via frankfurter.dev (weekends fall back to the prior business day). */
async function usdToNzdRate(date: string): Promise<number> {
  const cached = fxCache.get(date);
  if (cached !== undefined) return cached;
  const res = await fetch(`https://api.frankfurter.dev/v1/${date}?base=USD&symbols=NZD`, {
    headers: { accept: "application/json" },
  });
  if (!res.ok) throw new Error(`frankfurter ${res.status} for ${date}`);
  const body = (await res.json()) as { rates?: { NZD?: number } };
  const rate = body.rates?.NZD;
  if (!rate || !Number.isFinite(rate)) throw new Error(`No USD->NZD rate for ${date}`);
  fxCache.set(date, rate);
  return rate;
}

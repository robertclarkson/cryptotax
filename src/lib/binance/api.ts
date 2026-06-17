import { createHmac } from "node:crypto";

const BASE = "https://api.binance.com";
// myTrades costs 20 weight; cap ~210 calls/min to stay inside the 6000/min limit
const THROTTLE_MS = 280;

let lastCallAt = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface BinanceTrade {
  symbol: string;
  id: number;
  orderId: number;
  price: string;
  qty: string;
  quoteQty: string;
  commission: string;
  commissionAsset: string;
  time: number;
  isBuyer: boolean;
}

export interface SymbolInfo {
  symbol: string;
  baseAsset: string;
  quoteAsset: string;
}

function credentials() {
  const key = process.env.BINANCE_API_KEY;
  const secret = process.env.BINANCE_API_SECRET;
  if (!key || !secret) {
    throw new Error("Set BINANCE_API_KEY and BINANCE_API_SECRET in .env.local, then restart the dev server");
  }
  return { key, secret };
}

export function hasBinanceCredentials(): boolean {
  return Boolean(process.env.BINANCE_API_KEY && process.env.BINANCE_API_SECRET);
}

async function throttled() {
  const wait = lastCallAt + THROTTLE_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastCallAt = Date.now();
}

async function signedGet<T>(path: string, params: Record<string, string | number>): Promise<T> {
  const { key, secret } = credentials();
  const qs = new URLSearchParams({
    ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
    timestamp: String(Date.now()),
    recvWindow: "10000",
  }).toString();
  const signature = createHmac("sha256", secret).update(qs).digest("hex");

  for (let attempt = 0; ; attempt++) {
    await throttled();
    const res = await fetch(`${BASE}${path}?${qs}&signature=${signature}`, {
      headers: { "X-MBX-APIKEY": key },
    });
    if (res.status === 429 || res.status === 418) {
      const retryAfter = Number(res.headers.get("retry-after") ?? "30");
      if (attempt >= 3) throw new Error(`Binance rate limit persisted on ${path}`);
      await sleep((retryAfter + 1) * 1000);
      continue;
    }
    const body = await res.json();
    if (!res.ok) {
      throw new Error(`Binance ${res.status} on ${path}: ${JSON.stringify(body).slice(0, 200)}`);
    }
    return body as T;
  }
}

/** All current spot symbols (delisted pairs are NOT included — probe those separately). */
export async function getAllSymbols(): Promise<SymbolInfo[]> {
  await throttled();
  const res = await fetch(`${BASE}/api/v3/exchangeInfo`);
  if (!res.ok) throw new Error(`Binance exchangeInfo ${res.status}`);
  const body = (await res.json()) as { symbols: { symbol: string; baseAsset: string; quoteAsset: string }[] };
  return body.symbols.map((s) => ({ symbol: s.symbol, baseAsset: s.baseAsset, quoteAsset: s.quoteAsset }));
}

/**
 * Full trade history for one symbol, oldest first, paginated via fromId
 * (avoids the 24h startTime/endTime window restriction). Returns [] for
 * symbols never traded; throws on invalid symbols.
 */
export async function getMyTrades(symbol: string): Promise<BinanceTrade[]> {
  const all: BinanceTrade[] = [];
  let fromId = 0;
  for (;;) {
    const page = await signedGet<BinanceTrade[]>("/api/v3/myTrades", {
      symbol,
      fromId,
      limit: 1000,
    });
    all.push(...page);
    if (page.length < 1000) return all;
    fromId = page[page.length - 1].id + 1;
  }
}

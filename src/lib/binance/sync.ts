import { insertParsedLegs } from "@/lib/importers/insert";
import { resolvePendingPrices } from "@/lib/prices/resolve";
import { getAllSymbols, getMyTrades, type BinanceTrade, type SymbolInfo } from "./api";
import { binanceTradesToLegs } from "./normalize";

/** NZD pairs Binance delisted (absent from exchangeInfo) — probed explicitly. */
const DELISTED_PROBES: SymbolInfo[] = [
  { symbol: "BTCNZD", baseAsset: "BTC", quoteAsset: "NZD" },
  { symbol: "ETHNZD", baseAsset: "ETH", quoteAsset: "NZD" },
  { symbol: "BNBNZD", baseAsset: "BNB", quoteAsset: "NZD" },
  { symbol: "ADANZD", baseAsset: "ADA", quoteAsset: "NZD" },
  { symbol: "XRPNZD", baseAsset: "XRP", quoteAsset: "NZD" },
  { symbol: "DOGENZD", baseAsset: "DOGE", quoteAsset: "NZD" },
];

export interface BinanceSyncProgress {
  phase: "scanning" | "done" | "error";
  scanned: number;
  totalSymbols: number;
  tradesFound: number;
  inserted: number;
  duplicates: number;
  errors: string[];
  startedAt: number;
  finishedAt?: number;
}

// Single-flight sync with observable progress (shared across server actions/pages)
const globalForSync = globalThis as unknown as {
  __binanceSync?: { progress: BinanceSyncProgress; promise: Promise<BinanceSyncProgress> } | null;
};

export function getBinanceSyncProgress(): BinanceSyncProgress | null {
  return globalForSync.__binanceSync?.progress ?? null;
}

/** USD-equivalents accepted when the user filters by "USD". */
const USD_STABLES = ["USDT", "BUSD", "USDC", "TUSD", "FDUSD", "DAI", "USD"];

export function startBinanceSync(sinceMs: number, assets?: string[]): BinanceSyncProgress {
  if (globalForSync.__binanceSync && globalForSync.__binanceSync.progress.phase === "scanning") {
    return globalForSync.__binanceSync.progress;
  }
  const progress: BinanceSyncProgress = {
    phase: "scanning",
    scanned: 0,
    totalSymbols: 0,
    tradesFound: 0,
    inserted: 0,
    duplicates: 0,
    errors: [],
    startedAt: Date.now(),
  };
  const promise = runSync(sinceMs, progress, assets)
    .catch((e) => {
      progress.phase = "error";
      progress.errors.push(e instanceof Error ? e.message : String(e));
      return progress;
    })
    .finally(() => {
      progress.finishedAt = Date.now();
    });
  globalForSync.__binanceSync = { progress, promise };
  return progress;
}

async function runSync(
  sinceMs: number,
  progress: BinanceSyncProgress,
  assets?: string[]
): Promise<BinanceSyncProgress> {
  const listed = await getAllSymbols();
  const bySymbol = new Map(listed.map((s) => [s.symbol, s]));
  for (const probe of DELISTED_PROBES) {
    if (!bySymbol.has(probe.symbol)) bySymbol.set(probe.symbol, probe);
  }

  // Optional asset filter: only scan pairs where BOTH sides are in the set.
  // "USD" expands to the stablecoins; NZD is always included as the home fiat.
  let symbols = [...bySymbol.values()];
  if (assets && assets.length > 0) {
    const set = new Set(["NZD"]);
    for (const a of assets.map((x) => x.trim().toUpperCase()).filter(Boolean)) {
      if (a === "USD") USD_STABLES.forEach((s) => set.add(s));
      else set.add(a);
    }
    symbols = symbols.filter((s) => set.has(s.baseAsset) && set.has(s.quoteAsset));
  }
  progress.totalSymbols = symbols.length;

  const allTrades: BinanceTrade[] = [];
  for (const s of symbols) {
    try {
      const trades = await getMyTrades(s.symbol);
      const inRange = trades.filter((t) => t.time >= sinceMs);
      if (inRange.length > 0) {
        allTrades.push(...inRange);
        progress.tradesFound = allTrades.length;
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // Invalid/delisted probe symbols are expected; only surface real failures
      if (!msg.includes("Invalid symbol")) {
        progress.errors.push(`${s.symbol}: ${msg}`);
        if (progress.errors.length > 20) throw new Error("Too many Binance errors — aborting scan");
      }
    }
    progress.scanned++;
  }

  const { legs, errors } = binanceTradesToLegs(allTrades, (symbol) => {
    const s = bySymbol.get(symbol);
    return s ? { base: s.baseAsset, quote: s.quoteAsset } : null;
  });
  progress.errors.push(...errors);

  if (legs.length > 0) {
    const summary = insertParsedLegs("binance", "binance-api-sync", legs);
    progress.inserted = summary.inserted;
    progress.duplicates = summary.skipped;
    resolvePendingPrices().catch(() => {});
  }

  progress.phase = "done";
  return progress;
}

import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { coinMap, priceCache, transactions } from "@/db/schema";
import { utcDateOf } from "@/lib/taxYear";
import { fetchPrice } from "./provider";

export interface ResolveSummary {
  resolved: number;
  stillPending: number;
  errors: string[];
}

function getCoinMap(): Map<string, string> {
  const rows = db.select().from(coinMap).all();
  return new Map(rows.map((r) => [r.ticker, r.coinGeckoId]));
}

function getCachedPrice(coinGeckoId: string, date: string) {
  return db
    .select()
    .from(priceCache)
    .where(and(eq(priceCache.coinGeckoId, coinGeckoId), eq(priceCache.date, date)))
    .get();
}

// One resolver at a time, shared across server actions/pages (dev hot-reload safe).
const globalForResolve = globalThis as unknown as {
  __priceResolveInFlight?: Promise<ResolveSummary> | null;
};

export function isPriceResolveRunning(): boolean {
  return globalForResolve.__priceResolveInFlight != null;
}

/**
 * Resolve NZD values for all pending transactions, fetching missing
 * historical prices from CoinGecko (throttled to ~24 req/min — a large first
 * import can take many minutes). If a resolve is already running, the caller
 * joins it instead of starting a second one. Never throws on individual
 * failures — rows simply stay pending and the error is reported.
 */
export function resolvePendingPrices(): Promise<ResolveSummary> {
  if (globalForResolve.__priceResolveInFlight) return globalForResolve.__priceResolveInFlight;
  const run = doResolve().finally(() => {
    globalForResolve.__priceResolveInFlight = null;
  });
  globalForResolve.__priceResolveInFlight = run;
  return run;
}

async function doResolve(): Promise<ResolveSummary> {
  const tickers = getCoinMap();
  const errors: string[] = [];

  const pending = db
    .select()
    .from(transactions)
    .where(and(eq(transactions.nzdValueSource, "pending"), isNull(transactions.nzdValue)))
    .all();

  // Collect every (coin, date) this batch needs.
  const needed = new Map<string, { ticker: string; coinGeckoId: string; date: string }>();
  const requirePrice = (ticker: string, date: string) => {
    const id = tickers.get(ticker);
    if (!id) {
      errors.push(`No CoinGecko mapping for ticker ${ticker} — add it on the Prices page`);
      return null;
    }
    const key = `${id}|${date}`;
    if (!needed.has(key)) needed.set(key, { ticker, coinGeckoId: id, date });
    return id;
  };

  for (const tx of pending) {
    if (tx.rawCurrency === "COUNTERPART") continue; // copies from its linked leg
    const date = utcDateOf(tx.timestamp);
    requirePrice(tx.coin, date);
    if (tx.rawFeeCurrency && tx.rawFeeCurrency !== "USD" && tx.rawFeeCurrency !== "NZD") {
      requirePrice(tx.rawFeeCurrency, date);
    }
  }

  // Fetch whatever the cache doesn't have.
  for (const { ticker, coinGeckoId, date } of needed.values()) {
    if (getCachedPrice(coinGeckoId, date)) continue;
    try {
      const price = await fetchPrice(ticker, coinGeckoId, date);
      db.insert(priceCache)
        .values({
          coinGeckoId,
          date,
          usdPrice: price.usd,
          nzdPrice: price.nzd,
          manual: 0,
          fetchedAt: Date.now(),
        })
        .onConflictDoNothing()
        .run();
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }

  const resolvedCount = applyCachedPrices();
  const stillPending = db
    .select()
    .from(transactions)
    .where(and(eq(transactions.nzdValueSource, "pending"), isNull(transactions.nzdValue)))
    .all().length;

  return { resolved: resolvedCount, stillPending, errors: [...new Set(errors)] };
}

/**
 * Fill pending transactions from the price cache (no network). Returns the
 * number of transactions resolved. Safe to call repeatedly.
 */
export function applyCachedPrices(): number {
  const tickers = getCoinMap();
  let resolved = 0;

  const pending = db
    .select()
    .from(transactions)
    .where(and(eq(transactions.nzdValueSource, "pending"), isNull(transactions.nzdValue)))
    .all();

  const priceFor = (ticker: string, date: string) => {
    const id = tickers.get(ticker);
    if (!id) return null;
    return getCachedPrice(id, date) ?? null;
  };

  // First pass: independent legs.
  for (const tx of pending) {
    if (tx.rawCurrency === "COUNTERPART") continue;
    const date = utcDateOf(tx.timestamp);
    const own = priceFor(tx.coin, date);
    if (!own || own.nzdPrice == null) continue;

    let nzdValue: number;
    if (tx.rawCurrency === "USD" && tx.rawValue != null) {
      // Implied USD→NZD rate from the same coin/date preserves the executed trade price.
      if (own.usdPrice == null || own.usdPrice === 0) continue;
      nzdValue = tx.rawValue * (own.nzdPrice / own.usdPrice);
    } else {
      nzdValue = tx.units * own.nzdPrice;
    }

    let feeNzd = tx.feeNzd;
    if (tx.rawFeeValue != null && tx.rawFeeCurrency) {
      if (tx.rawFeeCurrency === "USD") {
        if (own.usdPrice == null || own.usdPrice === 0) continue;
        feeNzd = tx.rawFeeValue * (own.nzdPrice / own.usdPrice);
      } else if (tx.rawFeeCurrency === "NZD") {
        feeNzd = tx.rawFeeValue;
      } else {
        const feePrice = priceFor(tx.rawFeeCurrency, date);
        if (!feePrice || feePrice.nzdPrice == null) continue;
        feeNzd = tx.rawFeeValue * feePrice.nzdPrice;
      }
    }

    db.update(transactions)
      .set({ nzdValue, feeNzd, nzdValueSource: "coingecko" })
      .where(eq(transactions.id, tx.id))
      .run();
    resolved++;
  }

  // Second pass: counterpart legs copy the shared trade value.
  for (const tx of pending) {
    if (tx.rawCurrency !== "COUNTERPART" || tx.counterpartId == null) continue;
    const counter = db
      .select()
      .from(transactions)
      .where(eq(transactions.id, tx.counterpartId))
      .get();
    if (!counter || counter.nzdValue == null) continue;
    db.update(transactions)
      .set({ nzdValue: counter.nzdValue, nzdValueSource: "coingecko" })
      .where(eq(transactions.id, tx.id))
      .run();
    resolved++;
  }

  return resolved;
}

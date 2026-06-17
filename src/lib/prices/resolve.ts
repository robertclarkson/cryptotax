import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { coinMap, priceCache, transactions } from "@/db/schema";
import { utcDateOf } from "@/lib/taxYear";
import { fetchPrice } from "./provider";
import { FX_FIATS, fetchFxToNzd } from "./fx";

const fxCacheId = (currency: string) => `fx:${currency}`;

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

  // Fiat (currency, date) pairs needing an FX rate to NZD.
  const fxNeeded = new Map<string, { currency: string; date: string }>();
  const requireFx = (currency: string, date: string) => {
    fxNeeded.set(`${currency}|${date}`, { currency, date });
  };

  for (const tx of pending) {
    if (tx.rawCurrency === "COUNTERPART") continue; // copies from its linked leg
    const date = utcDateOf(tx.timestamp);
    // GBP/EUR/etc. value legs convert via an FX rate; USD and market-priced
    // legs need the coin's own NZD/USD price.
    if (tx.rawCurrency && FX_FIATS.has(tx.rawCurrency)) {
      requireFx(tx.rawCurrency, date);
    } else {
      requirePrice(tx.coin, date);
    }
    if (tx.rawFeeCurrency && tx.rawFeeCurrency !== "USD" && tx.rawFeeCurrency !== "NZD") {
      if (FX_FIATS.has(tx.rawFeeCurrency)) requireFx(tx.rawFeeCurrency, date);
      else requirePrice(tx.rawFeeCurrency, date); // crypto fee coin
    }
  }

  // Fetch missing coin prices.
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

  // Fetch missing FX rates (cached in price_cache under a synthetic fx:<CCY> id).
  for (const { currency, date } of fxNeeded.values()) {
    const id = fxCacheId(currency);
    if (getCachedPrice(id, date)) continue;
    try {
      const rate = await fetchFxToNzd(currency, date);
      db.insert(priceCache)
        .values({ coinGeckoId: id, date, usdPrice: null, nzdPrice: rate, manual: 0, fetchedAt: Date.now() })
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
  const fxRateFor = (currency: string, date: string) =>
    getCachedPrice(fxCacheId(currency), date)?.nzdPrice ?? null;

  // First pass: independent legs.
  for (const tx of pending) {
    if (tx.rawCurrency === "COUNTERPART") continue;
    const date = utcDateOf(tx.timestamp);
    const own = priceFor(tx.coin, date);
    const usesFx = tx.rawCurrency != null && FX_FIATS.has(tx.rawCurrency);

    // FX-valued legs don't need the coin's price; market/USD legs do.
    if (!usesFx && (!own || own.nzdPrice == null)) continue;

    let nzdValue: number;
    if (usesFx && tx.rawValue != null) {
      // Actual executed value converted at the historical fiat→NZD rate.
      const rate = fxRateFor(tx.rawCurrency!, date);
      if (rate == null) continue;
      nzdValue = tx.rawValue * rate;
    } else if (tx.rawCurrency === "USD" && tx.rawValue != null) {
      // Implied USD→NZD rate from the same coin/date preserves the executed trade price.
      if (own!.usdPrice == null || own!.usdPrice === 0) continue;
      nzdValue = tx.rawValue * (own!.nzdPrice! / own!.usdPrice);
    } else {
      nzdValue = tx.units * own!.nzdPrice!;
    }

    let feeNzd = tx.feeNzd;
    if (tx.rawFeeValue != null && tx.rawFeeCurrency) {
      if (tx.rawFeeCurrency === "NZD") {
        feeNzd = tx.rawFeeValue;
      } else if (FX_FIATS.has(tx.rawFeeCurrency)) {
        const rate = fxRateFor(tx.rawFeeCurrency, date);
        if (rate == null) continue;
        feeNzd = tx.rawFeeValue * rate;
      } else if (tx.rawFeeCurrency === "USD") {
        if (!own || own.usdPrice == null || own.usdPrice === 0) continue;
        feeNzd = tx.rawFeeValue * (own.nzdPrice! / own.usdPrice);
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

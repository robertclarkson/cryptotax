"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { coinMap, priceCache } from "@/db/schema";
import { applyCachedPrices, resolvePendingPrices } from "@/lib/prices/resolve";

export interface PricesState {
  message?: string;
  error?: string;
}

export async function fetchMissingPrices(): Promise<PricesState> {
  const result = await resolvePendingPrices();
  revalidateAll();
  const parts = [`${result.resolved} resolved`, `${result.stillPending} still pending`];
  return {
    message: parts.join(", "),
    error: result.errors.length ? result.errors.join(" | ") : undefined,
  };
}

const manualPriceSchema = z.object({
  coinGeckoId: z.string().trim().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  nzdPrice: z.coerce.number().positive(),
});

export async function setManualPrice(_prev: PricesState, formData: FormData): Promise<PricesState> {
  const parsed = manualPriceSchema.safeParse({
    coinGeckoId: formData.get("coinGeckoId"),
    date: formData.get("date"),
    nzdPrice: formData.get("nzdPrice"),
  });
  if (!parsed.success) return { error: "Enter a valid NZD price" };
  const v = parsed.data;

  db.insert(priceCache)
    .values({
      coinGeckoId: v.coinGeckoId,
      date: v.date,
      usdPrice: null,
      nzdPrice: v.nzdPrice,
      manual: 1,
      fetchedAt: Date.now(),
    })
    .onConflictDoUpdate({
      target: [priceCache.coinGeckoId, priceCache.date],
      set: { nzdPrice: v.nzdPrice, manual: 1, fetchedAt: Date.now() },
    })
    .run();

  const resolved = applyCachedPrices();
  revalidateAll();
  return { message: `Price saved — ${resolved} transaction${resolved === 1 ? "" : "s"} resolved` };
}

const mappingSchema = z.object({
  ticker: z.string().trim().min(1).max(12).transform((s) => s.toUpperCase()),
  coinGeckoId: z
    .string()
    .trim()
    .min(1)
    .transform((s) => s.toLowerCase()),
});

export async function setCoinMapping(_prev: PricesState, formData: FormData): Promise<PricesState> {
  const parsed = mappingSchema.safeParse({
    ticker: formData.get("ticker"),
    coinGeckoId: formData.get("coinGeckoId"),
  });
  if (!parsed.success) return { error: "Enter a ticker and its CoinGecko id" };
  const v = parsed.data;

  db.insert(coinMap)
    .values({ ticker: v.ticker, coinGeckoId: v.coinGeckoId })
    .onConflictDoUpdate({ target: coinMap.ticker, set: { coinGeckoId: v.coinGeckoId } })
    .run();

  revalidateAll();
  return { message: `Mapped ${v.ticker} → ${v.coinGeckoId}` };
}

function revalidateAll() {
  revalidatePath("/");
  revalidatePath("/transactions");
  revalidatePath("/prices");
}

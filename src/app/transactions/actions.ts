"use server";

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { transactions } from "@/db/schema";
import { nzLocalToUtc } from "@/lib/taxYear";
import { resolvePendingPrices } from "@/lib/prices/resolve";

const txSchema = z.object({
  datetime: z.string().min(1, "Date/time is required"),
  type: z.enum(["buy", "sell"]),
  coin: z
    .string()
    .trim()
    .min(1, "Coin is required")
    .max(12)
    .transform((s) => s.toUpperCase()),
  units: z.coerce.number().positive("Units must be > 0"),
  nzdValue: z
    .string()
    .trim()
    .transform((s) => (s === "" ? null : Number(s)))
    .pipe(z.number().nonnegative().nullable()),
  feeNzd: z
    .string()
    .trim()
    .transform((s) => (s === "" ? 0 : Number(s)))
    .pipe(z.number().nonnegative()),
  notes: z.string().trim().max(500).optional(),
  // crypto-to-crypto mode: also dispose of this coin in the same trade
  c2c: z.coerce.boolean().optional(),
  c2cCoin: z
    .string()
    .trim()
    .max(12)
    .transform((s) => s.toUpperCase())
    .optional(),
  c2cUnits: z.coerce.number().positive().optional(),
});

export type TxFormState = { error?: string; fieldErrors?: Record<string, string> };

function parseForm(formData: FormData) {
  const parsed = txSchema.safeParse({
    datetime: formData.get("datetime"),
    type: formData.get("type"),
    coin: formData.get("coin"),
    units: formData.get("units"),
    nzdValue: formData.get("nzdValue") ?? "",
    feeNzd: formData.get("feeNzd") ?? "",
    notes: formData.get("notes") ?? "",
    c2c: formData.get("c2c") === "on",
    c2cCoin: (formData.get("c2cCoin") as string) || undefined,
    c2cUnits: (formData.get("c2cUnits") as string) || undefined,
  });
  return parsed;
}

export async function createTransaction(
  _prev: TxFormState,
  formData: FormData
): Promise<TxFormState> {
  const parsed = parseForm(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues.map((i) => i.message).join("; ") };
  }
  const v = parsed.data;
  const timestamp = nzLocalToUtc(v.datetime);

  if (v.c2c && (!v.c2cCoin || !v.c2cUnits)) {
    return { error: "Crypto-to-crypto mode needs the other coin and its units" };
  }

  const main = db
    .insert(transactions)
    .values({
      timestamp,
      type: v.type,
      coin: v.coin,
      units: v.units,
      nzdValue: v.nzdValue,
      nzdValueSource: v.nzdValue == null ? "pending" : "manual",
      feeNzd: v.feeNzd,
      source: "manual",
      sourceRowId: randomUUID(),
      notes: v.notes || null,
    })
    .returning({ id: transactions.id })
    .get();

  if (v.c2c && v.c2cCoin && v.c2cUnits) {
    // The counterpart leg is the opposite side of the trade, sharing the NZD value.
    const counter = db
      .insert(transactions)
      .values({
        timestamp,
        type: v.type === "buy" ? "sell" : "buy",
        coin: v.c2cCoin,
        units: v.c2cUnits,
        nzdValue: v.nzdValue,
        nzdValueSource: v.nzdValue == null ? "pending" : "manual",
        rawCurrency: v.nzdValue == null ? "COUNTERPART" : null,
        feeNzd: 0,
        source: "manual",
        sourceRowId: randomUUID(),
        counterpartId: main.id,
        notes: v.notes || null,
      })
      .returning({ id: transactions.id })
      .get();
    db.update(transactions)
      .set({ counterpartId: counter.id })
      .where(eq(transactions.id, main.id))
      .run();
  }

  if (v.nzdValue == null) {
    resolvePendingPrices().catch(() => {});
  }

  revalidatePath("/");
  revalidatePath("/transactions");
  redirect("/transactions");
}

const openingSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick an as-at date"),
  coin: z
    .string()
    .trim()
    .min(1, "Coin is required")
    .max(12)
    .transform((s) => s.toUpperCase()),
  units: z.coerce.number().positive("Units must be > 0"),
  costBasis: z
    .string()
    .trim()
    .transform((s) => (s === "" ? null : Number(s)))
    .pipe(z.number().nonnegative().nullable()),
});

export async function createOpeningPosition(
  _prev: TxFormState,
  formData: FormData
): Promise<TxFormState> {
  const parsed = openingSchema.safeParse({
    date: formData.get("date"),
    coin: formData.get("coin"),
    units: formData.get("units"),
    costBasis: formData.get("costBasis") ?? "",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues.map((i) => i.message).join("; ") };
  }
  const v = parsed.data;

  db.insert(transactions)
    .values({
      // midnight NZ time on the as-at date, so it precedes any trade that day
      timestamp: nzLocalToUtc(`${v.date}T00:00`),
      type: "buy",
      kind: "opening",
      coin: v.coin,
      units: v.units,
      nzdValue: v.costBasis,
      nzdValueSource: v.costBasis == null ? "pending" : "manual",
      feeNzd: 0,
      source: "manual",
      sourceRowId: randomUUID(),
      notes: `Opening position as at ${v.date}`,
    })
    .run();

  if (v.costBasis == null) {
    resolvePendingPrices().catch(() => {});
  }

  revalidatePath("/");
  revalidatePath("/transactions");
  redirect("/transactions");
}

export async function updateOpeningPosition(
  id: number,
  _prev: TxFormState,
  formData: FormData
): Promise<TxFormState> {
  const parsed = openingSchema.safeParse({
    date: formData.get("date"),
    coin: formData.get("coin"),
    units: formData.get("units"),
    costBasis: formData.get("costBasis") ?? "",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues.map((i) => i.message).join("; ") };
  }
  const v = parsed.data;
  const existing = db.select().from(transactions).where(eq(transactions.id, id)).get();
  if (!existing) return { error: "Opening position not found" };

  db.update(transactions)
    .set({
      timestamp: nzLocalToUtc(`${v.date}T00:00`),
      coin: v.coin,
      units: v.units,
      nzdValue: v.costBasis,
      // A blank cost basis re-queues a market-price fetch; otherwise it's a manual value.
      nzdValueSource: v.costBasis == null ? "pending" : "manual",
      notes: `Opening position as at ${v.date}`,
    })
    .where(eq(transactions.id, id))
    .run();

  if (v.costBasis == null) {
    resolvePendingPrices().catch(() => {});
  }

  revalidatePath("/");
  revalidatePath("/transactions");
  redirect("/transactions");
}

export async function updateTransaction(
  id: number,
  _prev: TxFormState,
  formData: FormData
): Promise<TxFormState> {
  const parsed = parseForm(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues.map((i) => i.message).join("; ") };
  }
  const v = parsed.data;
  const existing = db.select().from(transactions).where(eq(transactions.id, id)).get();
  if (!existing) return { error: "Transaction not found" };

  // An explicit NZD value on the form is a manual override; clearing it re-queues a fetch.
  const nzdChanged = v.nzdValue !== existing.nzdValue;
  const nzdValueSource =
    v.nzdValue == null ? "pending" : nzdChanged ? "manual" : existing.nzdValueSource;

  db.update(transactions)
    .set({
      timestamp: nzLocalToUtc(v.datetime),
      type: v.type,
      coin: v.coin,
      units: v.units,
      nzdValue: v.nzdValue,
      nzdValueSource,
      feeNzd: v.feeNzd,
      notes: v.notes || null,
    })
    .where(eq(transactions.id, id))
    .run();

  if (v.nzdValue == null) {
    resolvePendingPrices().catch(() => {});
  }

  revalidatePath("/");
  revalidatePath("/transactions");
  redirect("/transactions");
}

export async function deleteTransaction(id: number): Promise<void> {
  const existing = db.select().from(transactions).where(eq(transactions.id, id)).get();
  if (!existing) return;
  db.delete(transactions).where(eq(transactions.id, id)).run();
  // Remove the other leg of a crypto-to-crypto trade too — half a trade is meaningless.
  if (existing.counterpartId != null) {
    db.delete(transactions).where(eq(transactions.id, existing.counterpartId)).run();
  }
  revalidatePath("/");
  revalidatePath("/transactions");
}

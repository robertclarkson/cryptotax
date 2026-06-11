"use server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { importBatches, transactions } from "@/db/schema";
import { decodeCsv, detectSource, parseCsv, type ImportSource } from "@/lib/importers";
import { findExistingRowIds, insertParsedLegs } from "@/lib/importers/insert";
import type { ParsedLeg, RowError } from "@/lib/importers/types";
import { applyCachedPrices, resolvePendingPrices } from "@/lib/prices/resolve";

function countPending(): number {
  return db
    .select({ id: transactions.id })
    .from(transactions)
    .where(and(eq(transactions.nzdValueSource, "pending"), isNull(transactions.nzdValue)))
    .all().length;
}

export interface PreviewLeg extends ParsedLeg {
  status: "new" | "duplicate";
}

export interface ImportState {
  step: "upload" | "preview" | "done";
  error?: string;
  source?: ImportSource;
  filename?: string;
  content?: string; // raw CSV, re-parsed deterministically on confirm
  legs?: PreviewLeg[];
  rowErrors?: RowError[];
  skipped?: RowError[];
  summary?: { inserted: number; skipped: number; resolved: number; stillPending: number; priceErrors: string[] };
}

export async function parseUpload(_prev: ImportState, formData: FormData): Promise<ImportState> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { step: "upload", error: "Choose a CSV file to upload" };
  }
  if (file.size > 10 * 1024 * 1024) {
    return { step: "upload", error: "File too large (>10 MB) — is this really a trade export?" };
  }
  const content = decodeCsv(await file.arrayBuffer());

  const explicit = formData.get("source") as string;
  const validSources: ImportSource[] = ["easycrypto", "kraken", "stacked", "xapo", "wirex"];
  const source = validSources.includes(explicit as ImportSource)
    ? (explicit as ImportSource)
    : detectSource(content);
  if (!source) {
    return {
      step: "upload",
      error: "Could not detect the exchange from the CSV headers — pick it manually",
    };
  }

  const { legs, errors, skipped } = parseCsv(source, content);
  if (legs.length === 0) {
    return {
      step: "upload",
      error: `No usable rows found. ${errors.map((e) => `Line ${e.line}: ${e.message}`).join(" | ")}`,
    };
  }

  const existing = findExistingRowIds(source, legs);
  return {
    step: "preview",
    source,
    filename: file.name,
    content,
    legs: legs.map((l) => ({ ...l, status: existing.has(l.sourceRowId) ? "duplicate" : "new" })),
    rowErrors: errors,
    skipped: skipped ?? [],
  };
}

export async function confirmImport(_prev: ImportState, formData: FormData): Promise<ImportState> {
  const source = formData.get("source") as ImportSource | null;
  const filename = formData.get("filename") as string | null;
  const content = formData.get("content") as string | null;
  if (!source || !content || !filename || (source !== "easycrypto" && source !== "kraken")) {
    return { step: "upload", error: "Nothing to confirm — upload a file first" };
  }

  const { legs } = parseCsv(source, content);
  const summary = insertParsedLegs(source, filename, legs);

  // Fill instantly from the local price cache, then fetch the rest in the
  // background — a large first import needs hundreds of throttled CoinGecko
  // calls and must not block this action.
  const resolved = applyCachedPrices();
  const stillPending = countPending();
  if (stillPending > 0) {
    resolvePendingPrices().catch(() => {});
  }

  revalidatePath("/");
  revalidatePath("/transactions");

  return {
    step: "done",
    source,
    filename,
    summary: {
      inserted: summary.inserted,
      skipped: summary.skipped,
      resolved,
      stillPending,
      priceErrors: [],
    },
  };
}

export async function deleteBatch(batchId: number): Promise<void> {
  db.delete(importBatches).where(eq(importBatches.id, batchId)).run();
  revalidatePath("/");
  revalidatePath("/transactions");
  revalidatePath("/import/batches");
}

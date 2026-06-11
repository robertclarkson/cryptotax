import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { importBatches, transactions } from "@/db/schema";
import type { ImportSource } from "./index";
import type { ParsedLeg } from "./types";

export interface InsertSummary {
  batchId: number;
  inserted: number;
  skipped: number;
}

/** Which of these legs' dedup keys already exist in the database? */
export function findExistingRowIds(source: ImportSource, legs: ParsedLeg[]): Set<string> {
  if (legs.length === 0) return new Set();
  const rows = db
    .select({ sourceRowId: transactions.sourceRowId })
    .from(transactions)
    .where(
      and(
        eq(transactions.source, source),
        inArray(transactions.sourceRowId, legs.map((l) => l.sourceRowId))
      )
    )
    .all();
  return new Set(rows.map((r) => r.sourceRowId));
}

/**
 * Insert parsed legs as a new import batch, skipping duplicates, and link the
 * counterpart ids of crypto-to-crypto leg pairs.
 */
export function insertParsedLegs(
  source: ImportSource,
  filename: string,
  legs: ParsedLeg[]
): InsertSummary {
  const existing = findExistingRowIds(source, legs);
  const fresh = legs.filter((l) => !existing.has(l.sourceRowId));
  const skipped = legs.length - fresh.length;

  const batch = db
    .insert(importBatches)
    .values({
      source,
      filename,
      importedAt: Date.now(),
      rowCount: fresh.length,
      skippedCount: skipped,
    })
    .returning({ id: importBatches.id })
    .get();

  const idsByGroup = new Map<string, number[]>();
  for (const leg of fresh) {
    const row = db
      .insert(transactions)
      .values({
        timestamp: leg.timestamp,
        type: leg.type,
        kind: leg.kind,
        coin: leg.coin,
        units: leg.units,
        nzdValue: leg.nzdValue,
        nzdValueSource: leg.nzdValueSource,
        feeNzd: leg.feeNzd,
        rawValue: leg.rawValue,
        rawCurrency: leg.rawCurrency,
        rawFeeValue: leg.rawFeeValue,
        rawFeeCurrency: leg.rawFeeCurrency,
        source,
        sourceRowId: leg.sourceRowId,
        importBatchId: batch.id,
        notes: leg.notes ?? null,
      })
      .onConflictDoNothing()
      .returning({ id: transactions.id })
      .get();
    if (row && leg.groupKey) {
      const ids = idsByGroup.get(leg.groupKey) ?? [];
      ids.push(row.id);
      idsByGroup.set(leg.groupKey, ids);
    }
  }

  for (const ids of idsByGroup.values()) {
    if (ids.length === 2) {
      db.update(transactions).set({ counterpartId: ids[1] }).where(eq(transactions.id, ids[0])).run();
      db.update(transactions).set({ counterpartId: ids[0] }).where(eq(transactions.id, ids[1])).run();
    }
  }

  return { batchId: batch.id, inserted: fresh.length, skipped };
}

import { asc } from "drizzle-orm";
import { db } from "@/db";
import { transactions } from "@/db/schema";
import { computeLedger } from "./wac";
import type { LedgerResult, NormalizedTx } from "./types";

export function loadAllTransactionsOrdered() {
  return db.select().from(transactions).orderBy(asc(transactions.timestamp), asc(transactions.id)).all();
}

export function toNormalized(rows: ReturnType<typeof loadAllTransactionsOrdered>): NormalizedTx[] {
  return rows.map((r) => ({
    id: r.id,
    timestamp: r.timestamp,
    type: r.type,
    coin: r.coin,
    units: r.units,
    nzdValue: r.nzdValue,
    feeNzd: r.feeNzd,
    counterpartId: r.counterpartId,
  }));
}

/** Recompute the full ledger from the database. Cheap at personal scale. */
export function getLedger(snapshotAts: number[] = []): LedgerResult {
  return computeLedger(toNormalized(loadAllTransactionsOrdered()), snapshotAts);
}

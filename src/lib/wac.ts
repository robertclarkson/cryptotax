import type {
  Disposal,
  Holding,
  LedgerEntry,
  LedgerResult,
  LedgerWarning,
  NormalizedTx,
} from "./types";

interface Pool {
  units: number;
  totalCost: number;
}

/**
 * Weighted-average-cost ledger over the full transaction history.
 *
 * Ordering: strict chronological; ties broken so that sell legs precede buy
 * legs (a crypto-to-crypto trade's disposal must use the pre-trade WAC), then
 * by id for determinism.
 *
 * NZ treatment: acquisition fees are capitalized into cost basis; disposal
 * fees reduce proceeds.
 */
export function computeLedger(
  txs: NormalizedTx[],
  snapshotAts: number[] = []
): LedgerResult {
  const ordered = [...txs].sort(
    (a, b) =>
      a.timestamp - b.timestamp ||
      sellFirst(a) - sellFirst(b) ||
      a.id - b.id
  );

  const pools = new Map<string, Pool>();
  const disposals: Disposal[] = [];
  const entries: LedgerEntry[] = [];
  const warnings: LedgerWarning[] = [];
  const snapshots = new Map<number, Map<string, Holding>>();
  const pendingSnapshots = [...snapshotAts].sort((a, b) => a - b);

  const takeSnapshotsBefore = (t: number) => {
    while (pendingSnapshots.length && pendingSnapshots[0] < t) {
      snapshots.set(pendingSnapshots.shift()!, holdingsFrom(pools));
    }
  };

  for (const tx of ordered) {
    takeSnapshotsBefore(tx.timestamp + 1); // snapshot covers all txs <= t

    if (tx.nzdValue == null) {
      warnings.push({
        kind: "unresolved-price",
        txId: tx.id,
        coin: tx.coin,
        timestamp: tx.timestamp,
      });
      const pool = pools.get(tx.coin) ?? { units: 0, totalCost: 0 };
      entries.push({
        txId: tx.id,
        timestamp: tx.timestamp,
        type: tx.type,
        coin: tx.coin,
        units: tx.units,
        nzdValue: null,
        feeNzd: tx.feeNzd,
        excluded: true,
        unitsBefore: pool.units,
        costBefore: pool.totalCost,
        wacBefore: pool.units > 0 ? pool.totalCost / pool.units : 0,
        unitsAfter: pool.units,
        costAfter: pool.totalCost,
        wacAfter: pool.units > 0 ? pool.totalCost / pool.units : 0,
      });
      continue;
    }

    const pool = pools.get(tx.coin) ?? { units: 0, totalCost: 0 };
    pools.set(tx.coin, pool);
    const unitsBefore = pool.units;
    const costBefore = pool.totalCost;
    const wacBefore = pool.units > 0 ? pool.totalCost / pool.units : 0;

    const entry: LedgerEntry = {
      txId: tx.id,
      timestamp: tx.timestamp,
      type: tx.type,
      coin: tx.coin,
      units: tx.units,
      nzdValue: tx.nzdValue,
      feeNzd: tx.feeNzd,
      excluded: false,
      unitsBefore,
      costBefore,
      wacBefore,
      unitsAfter: unitsBefore,
      costAfter: costBefore,
      wacAfter: wacBefore,
    };

    if (tx.type === "buy") {
      const costAdded = tx.nzdValue + tx.feeNzd;
      pool.totalCost += costAdded;
      pool.units += tx.units;
      entry.costAdded = costAdded;
    } else {
      if (tx.units > pool.units + 1e-12) {
        warnings.push({
          kind: "oversell",
          txId: tx.id,
          coin: tx.coin,
          unitsSold: tx.units,
          unitsHeld: pool.units,
          timestamp: tx.timestamp,
        });
      }
      const wac = pool.units > 0 ? pool.totalCost / pool.units : 0;
      const proceeds = tx.nzdValue - tx.feeNzd;
      const costBasis = tx.units * wac;
      disposals.push({
        txId: tx.id,
        timestamp: tx.timestamp,
        coin: tx.coin,
        units: tx.units,
        proceeds,
        costBasis,
        gain: proceeds - costBasis,
        wacAtSale: wac,
      });
      pool.totalCost -= costBasis;
      pool.units -= tx.units;
      // Clean up float dust when a position is fully closed
      if (Math.abs(pool.units) < 1e-9) {
        pool.units = 0;
        pool.totalCost = 0;
      }
      entry.wacAtSale = wac;
      entry.proceeds = proceeds;
      entry.costBasis = costBasis;
      entry.gain = proceeds - costBasis;
    }

    entry.unitsAfter = pool.units;
    entry.costAfter = pool.totalCost;
    entry.wacAfter = pool.units > 0 ? pool.totalCost / pool.units : 0;
    entries.push(entry);
  }

  takeSnapshotsBefore(Infinity);

  return { disposals, holdings: holdingsFrom(pools), snapshots, entries, warnings };
}

function sellFirst(tx: NormalizedTx): number {
  return tx.type === "sell" ? 0 : 1;
}

function holdingsFrom(pools: Map<string, Pool>): Map<string, Holding> {
  const out = new Map<string, Holding>();
  for (const [coin, pool] of pools) {
    if (pool.units === 0 && pool.totalCost === 0) continue;
    out.set(coin, {
      coin,
      units: pool.units,
      totalCost: pool.totalCost,
      wac: pool.units > 0 ? pool.totalCost / pool.units : 0,
    });
  }
  return out;
}

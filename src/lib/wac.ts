import type {
  Disposal,
  Holding,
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
      continue;
    }

    const pool = pools.get(tx.coin) ?? { units: 0, totalCost: 0 };
    pools.set(tx.coin, pool);

    if (tx.type === "buy") {
      pool.totalCost += tx.nzdValue + tx.feeNzd;
      pool.units += tx.units;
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
    }
  }

  takeSnapshotsBefore(Infinity);

  return { disposals, holdings: holdingsFrom(pools), snapshots, warnings };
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

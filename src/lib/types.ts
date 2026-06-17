export type TxType = "buy" | "sell";
export type TxSource =
  | "easycrypto"
  | "kraken"
  | "stacked"
  | "xapo"
  | "wirex"
  | "binance"
  | "coincorner"
  | "manual";
export type NzdValueSource = "csv" | "coingecko" | "manual" | "pending";
export type TxKind = "trade" | "spend" | "interest" | "cashback" | "opening";

/** A normalized transaction leg, as consumed by the WAC engine. */
export interface NormalizedTx {
  id: number;
  timestamp: number; // UTC epoch ms
  type: TxType;
  coin: string;
  units: number; // always positive
  nzdValue: number | null; // total NZD value excluding fee; null = unresolved
  feeNzd: number;
  /** Links the two legs of a crypto-to-crypto trade. */
  counterpartId?: number | null;
}

export interface Disposal {
  txId: number;
  timestamp: number;
  coin: string;
  units: number;
  proceeds: number; // nzdValue - feeNzd
  costBasis: number; // units * WAC at time of sale
  gain: number; // proceeds - costBasis
  wacAtSale: number;
}

export interface Holding {
  coin: string;
  units: number;
  totalCost: number;
  wac: number;
}

export type LedgerWarning =
  | { kind: "oversell"; txId: number; coin: string; unitsSold: number; unitsHeld: number; timestamp: number }
  | { kind: "unresolved-price"; txId: number; coin: string; timestamp: number };

/**
 * Per-transaction trace of the running WAC pool — the "working" behind every
 * number, in processing order. One entry per transaction (including ones
 * excluded for an unresolved price, flagged via `excluded`).
 */
export interface LedgerEntry {
  txId: number;
  timestamp: number;
  type: TxType;
  coin: string;
  units: number;
  nzdValue: number | null; // excl. fee
  feeNzd: number;
  excluded: boolean; // true when nzdValue is null (left out of the pool)
  // pool state for this coin immediately before the transaction
  unitsBefore: number;
  costBefore: number;
  wacBefore: number;
  // buy: amount added to the cost pool (nzdValue + fee)
  costAdded?: number;
  // sell: the disposal working
  wacAtSale?: number;
  costBasis?: number;
  proceeds?: number;
  gain?: number;
  // pool state immediately after
  unitsAfter: number;
  costAfter: number;
  wacAfter: number;
}

export interface LedgerResult {
  disposals: Disposal[];
  holdings: Map<string, Holding>;
  /** Holdings snapshots captured at each requested timestamp (state after all txs <= t). */
  snapshots: Map<number, Map<string, Holding>>;
  /** Per-transaction running-WAC trace in processing order (the working). */
  entries: LedgerEntry[];
  warnings: LedgerWarning[];
}

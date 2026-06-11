import type { NzdValueSource, TxKind, TxType } from "@/lib/types";

/** A normalized transaction leg produced by a CSV importer, pre-insert. */
export interface ParsedLeg {
  timestamp: number; // UTC epoch ms
  type: TxType;
  kind: TxKind;
  coin: string;
  units: number;
  nzdValue: number | null;
  nzdValueSource: NzdValueSource;
  feeNzd: number;
  rawValue: number | null;
  rawCurrency: string | null; // 'USD' | 'COUNTERPART' | null
  rawFeeValue: number | null;
  rawFeeCurrency: string | null;
  sourceRowId: string;
  /** Legs sharing a groupKey are the two sides of one crypto-to-crypto trade. */
  groupKey?: string;
  notes?: string | null;
}

export interface RowError {
  line: number;
  message: string;
}

export interface ParseResult {
  legs: ParsedLeg[];
  errors: RowError[];
  /** Rows intentionally not imported (transfers between own wallets, fiat-only rows). */
  skipped?: RowError[];
}

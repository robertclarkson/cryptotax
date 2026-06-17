import type { ParsedLeg } from "@/lib/importers/types";
import type { BinanceTrade } from "./api";

/**
 * Normalize Binance spot fills to transaction legs.
 *
 * - quote NZD          -> one fiat-native leg (Binance listed NZD pairs 2020-2022)
 * - any other quote (stablecoins included — they're crypto assets too) ->
 *   two linked c2c legs; the base coin drives valuation, the quote leg copies
 * - commission can be in any asset (often BNB): NZD -> feeNzd directly,
 *   otherwise rawFee converted at resolution time; attached to the base leg
 */
export function binanceTradesToLegs(
  trades: BinanceTrade[],
  baseQuoteOf: (symbol: string) => { base: string; quote: string } | null
): { legs: ParsedLeg[]; errors: string[] } {
  const legs: ParsedLeg[] = [];
  const errors: string[] = [];

  for (const t of trades) {
    const pair = baseQuoteOf(t.symbol);
    if (!pair) {
      errors.push(`Unknown symbol ${t.symbol} (trade ${t.id}) — cannot split base/quote`);
      continue;
    }
    const { base, quote } = pair;
    const qty = Number(t.qty);
    const quoteQty = Number(t.quoteQty);
    const commission = Number(t.commission);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(quoteQty) || quoteQty < 0) {
      errors.push(`Bad amounts on ${t.symbol} trade ${t.id}`);
      continue;
    }

    const type = t.isBuyer ? "buy" : "sell";
    const sourceRowId = `${t.symbol}:${t.id}`;
    const feeNzd = t.commissionAsset === "NZD" ? commission : 0;
    const rawFeeValue = commission > 0 && t.commissionAsset !== "NZD" ? commission : null;
    const rawFeeCurrency = rawFeeValue != null ? t.commissionAsset : null;

    if (quote === "NZD") {
      legs.push({
        timestamp: t.time,
        type,
        kind: "trade",
        coin: base,
        units: qty,
        nzdValue: quoteQty,
        nzdValueSource: "csv",
        feeNzd,
        rawValue: null,
        rawCurrency: null,
        rawFeeValue,
        rawFeeCurrency,
        sourceRowId,
      });
    } else {
      legs.push({
        timestamp: t.time,
        type,
        kind: "trade",
        coin: base,
        units: qty,
        nzdValue: null,
        nzdValueSource: "pending",
        feeNzd,
        rawValue: null,
        rawCurrency: null, // driving leg: units x NZD market price of base
        rawFeeValue,
        rawFeeCurrency,
        sourceRowId: `${sourceRowId}:base`,
        groupKey: sourceRowId,
      });
      legs.push({
        timestamp: t.time,
        type: t.isBuyer ? "sell" : "buy",
        kind: "trade",
        coin: quote,
        units: quoteQty,
        nzdValue: null,
        nzdValueSource: "pending",
        feeNzd: 0,
        rawValue: null,
        rawCurrency: "COUNTERPART",
        rawFeeValue: null,
        rawFeeCurrency: null,
        sourceRowId: `${sourceRowId}:quote`,
        groupKey: sourceRowId,
      });
    }
  }

  return { legs, errors };
}

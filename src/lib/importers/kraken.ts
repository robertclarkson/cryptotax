import { createHash } from "node:crypto";
import { parse } from "csv-parse/sync";
import { FIAT_TICKERS, KRAKEN_COLUMNS, matchHeader, parseNumber, splitKrakenPair } from "./columnMaps";
import type { ParseResult, ParsedLeg, RowError } from "./types";

/**
 * Kraken trades.csv export — one row per executed trade:
 * txid, ordertxid, pair, time (UTC), type, ordertype, price, cost, fee, vol, ...
 *
 * Normalization:
 * - crypto/NZD pair  -> one leg, NZD values straight from the CSV
 * - crypto/USD pair  -> one leg, pending; resolved later via implied USD->NZD rate
 * - crypto/crypto    -> two linked legs sharing one NZD market value (base leg drives,
 *                       quote leg copies); the trade fee rides on the base leg
 */
export function parseKraken(content: string): ParseResult {
  const records: Record<string, string>[] = parse(content, {
    columns: true,
    bom: true,
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
  });

  const legs: ParsedLeg[] = [];
  const errors: RowError[] = [];
  if (records.length === 0) return { legs, errors: [{ line: 1, message: "No data rows found" }] };

  const headers = Object.keys(records[0]);
  const col = Object.fromEntries(
    Object.entries(KRAKEN_COLUMNS).map(([k, candidates]) => [k, matchHeader(headers, candidates)])
  ) as Record<keyof typeof KRAKEN_COLUMNS, string | null>;

  const missing = (["pair", "time", "type", "cost", "vol"] as const).filter((k) => !col[k]);
  if (missing.length > 0) {
    return {
      legs,
      errors: [{ line: 1, message: `Unrecognized Kraken headers — missing: ${missing.join(", ")}. Found: ${headers.join(", ")}` }],
    };
  }

  records.forEach((row, i) => {
    const line = i + 2;
    const typeRaw = (row[col.type!] ?? "").trim().toLowerCase();
    if (typeRaw !== "buy" && typeRaw !== "sell") {
      errors.push({ line, message: `Unsupported trade type "${row[col.type!]}" — skipped` });
      return;
    }

    const split = splitKrakenPair(row[col.pair!] ?? "");
    if (!split) {
      errors.push({ line, message: `Could not split pair "${row[col.pair!]}" into base/quote` });
      return;
    }
    const [base, quote] = split;

    const timestamp = parseKrakenTime(row[col.time!]);
    if (timestamp == null) {
      errors.push({ line, message: `Unparseable time "${row[col.time!]}"` });
      return;
    }

    const vol = parseNumber(row[col.vol!]);
    const cost = parseNumber(row[col.cost!]);
    const fee = (col.fee ? parseNumber(row[col.fee]) : null) ?? 0;
    if (vol == null || vol <= 0 || cost == null || cost < 0) {
      errors.push({ line, message: `Invalid vol/cost: vol="${row[col.vol!]}" cost="${row[col.cost!]}"` });
      return;
    }

    const txid = (col.txid ? (row[col.txid] ?? "").trim() : "") ||
      createHash("sha256").update(`${row[col.time!]}|${row[col.pair!]}|${typeRaw}|${vol}|${cost}`).digest("hex").slice(0, 24);

    if (FIAT_TICKERS.has(quote)) {
      // Single leg: trade of base coin against fiat.
      const isNzd = quote === "NZD";
      if (!isNzd && quote !== "USD") {
        errors.push({ line, message: `Quote currency ${quote} not supported (only NZD, USD, or crypto) — skipped` });
        return;
      }
      legs.push({
        kind: "trade",
        timestamp,
        type: typeRaw,
        coin: base,
        units: vol,
        nzdValue: isNzd ? cost : null,
        nzdValueSource: isNzd ? "csv" : "pending",
        feeNzd: isNzd ? fee : 0,
        rawValue: isNzd ? null : cost,
        rawCurrency: isNzd ? null : "USD",
        rawFeeValue: isNzd ? null : fee,
        rawFeeCurrency: isNzd ? null : "USD",
        sourceRowId: txid,
      });
    } else {
      // Crypto-to-crypto: two legs sharing one NZD value, linked via groupKey.
      // Kraken type refers to the base: buy = receive base / dispose quote.
      const groupKey = txid;
      legs.push({
        kind: "trade",
        timestamp,
        type: typeRaw,
        coin: base,
        units: vol,
        nzdValue: null,
        nzdValueSource: "pending",
        feeNzd: 0,
        rawValue: null,
        rawCurrency: null, // driving leg: valued as units x NZD market price of base
        rawFeeValue: fee,
        rawFeeCurrency: quote, // Kraken fees on c2c pairs are charged in the quote currency
        sourceRowId: `${txid}:base`,
        groupKey,
      });
      legs.push({
        kind: "trade",
        timestamp,
        type: typeRaw === "buy" ? "sell" : "buy",
        coin: quote,
        units: cost,
        nzdValue: null,
        nzdValueSource: "pending",
        feeNzd: 0,
        rawValue: null,
        rawCurrency: "COUNTERPART",
        rawFeeValue: null,
        rawFeeCurrency: null,
        sourceRowId: `${txid}:quote`,
        groupKey,
      });
    }
  });

  return { legs, errors };
}

/** Kraken times are UTC, "YYYY-MM-DD HH:MM:SS.ffff". */
function parseKrakenTime(value: string | undefined): number | null {
  if (!value) return null;
  const iso = value.trim().replace(" ", "T") + (value.includes("Z") ? "" : "Z");
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

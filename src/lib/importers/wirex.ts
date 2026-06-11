import { createHash } from "node:crypto";
import { parse } from "csv-parse/sync";
import { parseNumber } from "./columnMaps";
import type { ParseResult, ParsedLeg, RowError } from "./types";

/**
 * Wirex annual statement (semicolon-separated; the raw file is UTF-16 and is
 * transcoded to UTF-8 before reaching this parser):
 *   Completed Date;Type;Description;Amount;Account Currency;Rate;
 *   Foreign Amount;Foreign Currency;Balance;Related Entity ID
 *
 * Mapping (BTC account, "Amount" is signed):
 * - Card Payment / ATM Withdrawal / Fee -> spend (disposal) at market value
 * - Exchange (BTC <-> WXT etc.)         -> two linked trade legs; BTC drives valuation
 * - Money Received / Money Sent / X-Account / Correction -> own-wallet transfers, skipped
 *
 * Dates are treated as UTC.
 */
export function parseWirex(content: string): ParseResult {
  const records: Record<string, string>[] = parse(content, {
    columns: true,
    bom: true,
    delimiter: ";",
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
  });

  const legs: ParsedLeg[] = [];
  const errors: RowError[] = [];
  const skipped: RowError[] = [];
  if (records.length === 0) return { legs, errors: [{ line: 1, message: "No data rows found" }] };

  const get = (row: Record<string, string>, name: string) => {
    const key = Object.keys(row).find((k) => k.trim().toLowerCase() === name);
    return key ? row[key] : undefined;
  };

  if (get(records[0], "completed date") === undefined || get(records[0], "account currency") === undefined) {
    return { legs, errors: [{ line: 1, message: "Unrecognized Wirex headers — expected 'Completed Date' / 'Account Currency' columns (is this the annual statement export?)" }] };
  }

  records.forEach((row, i) => {
    const line = i + 2;
    const type = (get(row, "type") ?? "").trim();
    const description = (get(row, "description") ?? "").trim();
    const amount = parseNumber(get(row, "amount"));
    const accountCurrency = (get(row, "account currency") ?? "").trim().toUpperCase();
    const foreignAmount = parseNumber(get(row, "foreign amount"));
    const foreignCurrency = (get(row, "foreign currency") ?? "").trim().toUpperCase();
    const balance = get(row, "balance") ?? "";
    const dateRaw = (get(row, "completed date") ?? "").trim();

    const timestamp = parseWirexDate(dateRaw);
    if (timestamp == null) {
      errors.push({ line, message: `Unparseable date "${dateRaw}"` });
      return;
    }
    if (amount == null || amount === 0) {
      skipped.push({ line, message: `${type} with no amount — skipped` });
      return;
    }

    const lower = type.toLowerCase();
    const sourceRowId = createHash("sha256")
      .update(`${dateRaw}|${type}|${amount}|${balance}`)
      .digest("hex")
      .slice(0, 24);

    if (["money received", "money sent", "x-account", "correction"].includes(lower)) {
      skipped.push({ line, message: `${type} (${description}) — own-wallet transfer, skipped` });
      return;
    }

    if (["card payment", "atm withdrawal", "fee"].includes(lower)) {
      if (amount > 0) {
        skipped.push({ line, message: `${type} with positive amount — refund? Skipped; add manually if needed` });
        return;
      }
      legs.push({
        timestamp,
        type: "sell",
        kind: "spend",
        coin: accountCurrency,
        units: Math.abs(amount),
        nzdValue: null,
        nzdValueSource: "pending",
        feeNzd: 0,
        rawValue: null,
        rawCurrency: null, // resolved as units x NZD market price
        rawFeeValue: null,
        rawFeeCurrency: null,
        sourceRowId,
        notes: `${type}: ${description}`.slice(0, 200),
      });
      return;
    }

    if (lower === "exchange") {
      if (!foreignCurrency || foreignAmount == null || foreignAmount <= 0) {
        errors.push({ line, message: `Exchange row missing foreign amount/currency — add manually` });
        return;
      }
      // The account-currency (BTC) side drives valuation; the foreign side copies.
      legs.push({
        timestamp,
        type: amount > 0 ? "buy" : "sell",
        kind: "trade",
        coin: accountCurrency,
        units: Math.abs(amount),
        nzdValue: null,
        nzdValueSource: "pending",
        feeNzd: 0,
        rawValue: null,
        rawCurrency: null,
        rawFeeValue: null,
        rawFeeCurrency: null,
        sourceRowId: `${sourceRowId}:base`,
        groupKey: sourceRowId,
        notes: description,
      });
      legs.push({
        timestamp,
        type: amount > 0 ? "sell" : "buy",
        kind: "trade",
        coin: foreignCurrency,
        units: foreignAmount,
        nzdValue: null,
        nzdValueSource: "pending",
        feeNzd: 0,
        rawValue: null,
        rawCurrency: "COUNTERPART",
        rawFeeValue: null,
        rawFeeCurrency: null,
        sourceRowId: `${sourceRowId}:quote`,
        groupKey: sourceRowId,
        notes: description,
      });
      return;
    }

    errors.push({ line, message: `Unknown Wirex type "${type}" (${amount} ${accountCurrency}) — add manually if taxable` });
  });

  return { legs, errors, skipped };
}

/** Wirex dates: "DD-MM-YYYY HH:mm:ss", treated as UTC. */
function parseWirexDate(value: string): number | null {
  if (!value) return null;
  const m = value.match(/^(\d{2})-(\d{2})-(\d{4})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (m) {
    const [, d, mo, y, hh, mm, ss = "00"] = m;
    const t = Date.parse(`${y}-${mo}-${d}T${hh}:${mm}:${ss}Z`);
    return Number.isNaN(t) ? null : t;
  }
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : t;
}

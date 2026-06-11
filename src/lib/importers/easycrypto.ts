import { createHash } from "node:crypto";
import { parse } from "csv-parse/sync";
import { fromZonedTime } from "date-fns-tz";
import { parseNumber } from "./columnMaps";
import type { ParseResult, ParsedLeg, RowError } from "./types";

/**
 * EasyCrypto order-history CSV (real format):
 *   Date,Order ID,Type,From symbol,To symbol,From amount,To amount,
 *   To address,To memo,Fiat Value,TXID,Network
 *
 * buy  = NZD -> coin (units = To amount,  NZD value = From amount)
 * sell = coin -> NZD (units = From amount, NZD value = To amount)
 * coin -> coin swaps emit two linked legs; the bought coin drives valuation
 * (Fiat Value used when present).
 *
 * Dates are NZ local time (EasyCrypto is an NZ service).
 */
export function parseEasyCrypto(content: string): ParseResult {
  const records: Record<string, string>[] = parse(content, {
    columns: true,
    bom: true,
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
  });

  const legs: ParsedLeg[] = [];
  const errors: RowError[] = [];
  const skipped: RowError[] = [];
  if (records.length === 0) return { legs, errors: [{ line: 1, message: "No data rows found" }] };

  const headers = Object.keys(records[0]).map((h) => h.trim().toLowerCase());
  const required = ["date", "order id", "type", "from symbol", "to symbol", "from amount", "to amount"];
  const missing = required.filter((h) => !headers.includes(h));
  if (missing.length > 0) {
    return {
      legs,
      errors: [{ line: 1, message: `Unrecognized EasyCrypto headers — missing: ${missing.join(", ")}` }],
    };
  }

  // Access by normalized header name
  const get = (row: Record<string, string>, name: string) => {
    const key = Object.keys(row).find((k) => k.trim().toLowerCase() === name);
    return key ? row[key] : undefined;
  };

  records.forEach((row, i) => {
    const line = i + 2;
    const from = (get(row, "from symbol") ?? "").trim().toUpperCase();
    const to = (get(row, "to symbol") ?? "").trim().toUpperCase();
    const fromAmount = parseNumber(get(row, "from amount"));
    const toAmount = parseNumber(get(row, "to amount"));
    const fiatValue = parseNumber(get(row, "fiat value"));
    const orderId = (get(row, "order id") ?? "").trim();
    const dateRaw = get(row, "date") ?? "";

    const timestamp = parseEasyCryptoDate(dateRaw);
    if (timestamp == null) {
      errors.push({ line, message: `Unparseable date "${dateRaw}"` });
      return;
    }
    if (!from || !to || fromAmount == null || fromAmount <= 0 || toAmount == null || toAmount <= 0) {
      errors.push({ line, message: `Invalid row: ${from || "?"} ${fromAmount} -> ${to || "?"} ${toAmount}` });
      return;
    }

    const sourceRowId =
      orderId ||
      createHash("sha256").update(`${dateRaw}|${from}|${fromAmount}|${to}|${toAmount}`).digest("hex").slice(0, 24);

    const fromIsFiat = from === "NZD";
    const toIsFiat = to === "NZD";

    if (fromIsFiat && toIsFiat) {
      skipped.push({ line, message: "NZD -> NZD row skipped" });
      return;
    }

    if (fromIsFiat) {
      // buy: NZD -> coin
      legs.push(leg({
        timestamp, type: "buy", coin: to, units: toAmount,
        nzdValue: fromAmount, nzdValueSource: "csv", sourceRowId,
      }));
    } else if (toIsFiat) {
      // sell: coin -> NZD
      legs.push(leg({
        timestamp, type: "sell", coin: from, units: fromAmount,
        nzdValue: toAmount, nzdValueSource: "csv", sourceRowId,
      }));
    } else {
      // coin -> coin swap: two linked legs sharing one NZD value
      const hasFiat = fiatValue != null && fiatValue > 0;
      legs.push(leg({
        timestamp, type: "buy", coin: to, units: toAmount,
        nzdValue: hasFiat ? fiatValue : null,
        nzdValueSource: hasFiat ? "csv" : "pending",
        sourceRowId: `${sourceRowId}:buy`,
        groupKey: sourceRowId,
      }));
      legs.push(leg({
        timestamp, type: "sell", coin: from, units: fromAmount,
        nzdValue: hasFiat ? fiatValue : null,
        nzdValueSource: hasFiat ? "csv" : "pending",
        rawCurrency: hasFiat ? null : "COUNTERPART",
        sourceRowId: `${sourceRowId}:sell`,
        groupKey: sourceRowId,
      }));
    }
  });

  return { legs, errors, skipped };
}

function leg(
  partial: Partial<ParsedLeg> &
    Pick<ParsedLeg, "timestamp" | "type" | "coin" | "units" | "nzdValue" | "nzdValueSource" | "sourceRowId">
): ParsedLeg {
  return {
    kind: "trade",
    feeNzd: 0,
    rawValue: null,
    rawCurrency: null,
    rawFeeValue: null,
    rawFeeCurrency: null,
    ...partial,
  };
}

/** EasyCrypto dates: "YYYY-MM-DD HH:mm:ss" in NZ local time. */
function parseEasyCryptoDate(value: string): number | null {
  const v = value.trim();
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(v)) {
    return fromZonedTime(v.replace(" ", "T"), "Pacific/Auckland").getTime();
  }
  const dmy = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (dmy) {
    const [, d, m, y, hh = "0", mm = "0", ss = "0"] = dmy;
    const pad = (s: string) => s.padStart(2, "0");
    return fromZonedTime(`${y}-${pad(m)}-${pad(d)}T${pad(hh)}:${pad(mm)}:${pad(ss)}`, "Pacific/Auckland").getTime();
  }
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}

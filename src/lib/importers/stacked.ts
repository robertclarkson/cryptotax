import { createHash } from "node:crypto";
import { parse } from "csv-parse/sync";
import { fromZonedTime } from "date-fns-tz";
import { parseNumber } from "./columnMaps";
import type { ParseResult, ParsedLeg, RowError } from "./types";

/**
 * Stacked transactions CSV:
 *   Date,Reference,Type,Sent Amount,Sent Currency,Received Amount,Received Currency,
 *   Fee Amount,Fee Currency,Payment Method,...
 *
 * Buy  = sent NZD, received crypto; fee usually NZD.
 * Sell = sent crypto, received NZD; fee usually in the crypto — converted to NZD
 *        via the trade's own implied price (received NZD / sent crypto), so no
 *        external price fetch is needed.
 *
 * Dates are NZ local time (Stacked is an NZ service).
 */
export function parseStacked(content: string): ParseResult {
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

  const get = (row: Record<string, string>, name: string) => {
    const key = Object.keys(row).find((k) => k.trim().toLowerCase() === name);
    return key ? row[key] : undefined;
  };

  if (get(records[0], "sent currency") === undefined || get(records[0], "reference") === undefined) {
    return { legs, errors: [{ line: 1, message: "Unrecognized Stacked headers — expected Reference / Sent Currency / Received Currency columns" }] };
  }

  records.forEach((row, i) => {
    const line = i + 2;
    const typeRaw = (get(row, "type") ?? "").trim().toLowerCase();
    const sentCur = (get(row, "sent currency") ?? "").trim().toUpperCase();
    const recvCur = (get(row, "received currency") ?? "").trim().toUpperCase();
    const sent = parseNumber(get(row, "sent amount"));
    const recv = parseNumber(get(row, "received amount"));
    const feeAmount = parseNumber(get(row, "fee amount")) ?? 0;
    const feeCur = (get(row, "fee currency") ?? "").trim().toUpperCase();
    const reference = (get(row, "reference") ?? "").trim();
    const dateRaw = (get(row, "date") ?? "").trim();

    if (typeRaw !== "buy" && typeRaw !== "sell") {
      errors.push({ line, message: `Unsupported type "${get(row, "type")}" — skipped` });
      return;
    }
    const timestamp = parseStackedDate(dateRaw);
    if (timestamp == null) {
      errors.push({ line, message: `Unparseable date "${dateRaw}"` });
      return;
    }
    if (sent == null || sent <= 0 || recv == null || recv <= 0 || !sentCur || !recvCur) {
      errors.push({ line, message: `Invalid amounts: sent ${sent} ${sentCur}, received ${recv} ${recvCur}` });
      return;
    }

    const sourceRowId =
      reference ||
      createHash("sha256").update(`${dateRaw}|${typeRaw}|${sent}|${sentCur}|${recv}|${recvCur}`).digest("hex").slice(0, 24);

    const base: Omit<ParsedLeg, "type" | "coin" | "units" | "nzdValue"> = {
      timestamp,
      kind: "trade",
      nzdValueSource: "csv",
      feeNzd: 0,
      rawValue: null,
      rawCurrency: null,
      rawFeeValue: null,
      rawFeeCurrency: null,
      sourceRowId,
    };

    if (sentCur === "NZD" && recvCur !== "NZD") {
      // Buy crypto with NZD. The trade's implied price converts a crypto fee.
      const impliedPrice = sent / recv;
      const feeNzd = feeCur === "NZD" ? feeAmount : feeCur === recvCur ? feeAmount * impliedPrice : 0;
      if (feeAmount > 0 && feeNzd === 0) {
        errors.push({ line, message: `Fee currency ${feeCur} unrecognized — fee ignored` });
      }
      legs.push({ ...base, type: "buy", coin: recvCur, units: recv, nzdValue: sent, feeNzd });
    } else if (recvCur === "NZD" && sentCur !== "NZD") {
      // Sell crypto for NZD.
      const impliedPrice = recv / sent;
      const feeNzd = feeCur === "NZD" ? feeAmount : feeCur === sentCur ? feeAmount * impliedPrice : 0;
      if (feeAmount > 0 && feeNzd === 0) {
        errors.push({ line, message: `Fee currency ${feeCur} unrecognized — fee ignored` });
      }
      legs.push({ ...base, type: "sell", coin: sentCur, units: sent, nzdValue: recv, feeNzd });
    } else {
      skipped.push({ line, message: `${sentCur} -> ${recvCur} row not supported — skipped` });
    }
  });

  return { legs, errors, skipped };
}

/** Stacked dates: "YYYY-MM-DD HH:mm:ss" in NZ local time. */
function parseStackedDate(value: string): number | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(value)) {
    return fromZonedTime(value.replace(" ", "T"), "Pacific/Auckland").getTime();
  }
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : t;
}

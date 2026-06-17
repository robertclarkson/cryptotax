import { createHash } from "node:crypto";
import { parse } from "csv-parse/sync";
import { parseNumber } from "./columnMaps";
import type { ParseResult, ParsedLeg, RowError } from "./types";

/**
 * CoinCorner transactions export (a GBP Bitcoin exchange):
 *   Date & Time,Store/Website,Detail,Type,Tx ID,Price,Price Currency,
 *   Gross,Gross Currency,Fee,Fee Currency,Net,Net Currency,Balance,Balance Currency
 *
 * Only "Trade" rows are crypto activity:
 *   Detail "Sold 0.0106 BTC"   -> sell; gross proceeds = Gross, fee = Fee, net = Net
 *   Detail "Bought 0.0519 BTC" -> buy;  total paid = |Gross|, fee = Fee, BTC value = |Net|
 * In both cases the value of the BTC leg excluding fee is units x Price, which
 * equals Gross for sells and |Net| for buys — we use the exchange's reported
 * figures directly so proceeds/cost tie out exactly.
 *
 * Bank deposit/withdrawal and the Coinfloor GBP balance transfer are fiat
 * movements between the user's own accounts, so they're skipped.
 *
 * Values are GBP: the BTC leg is left pending and resolved to NZD via the
 * historical GBP->NZD rate (rawCurrency 'GBP'). Dates are treated as UTC.
 */
export function parseCoinCorner(content: string): ParseResult {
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

  if (get(records[0], "detail") === undefined || get(records[0], "gross currency") === undefined) {
    return { legs, errors: [{ line: 1, message: "Unrecognized CoinCorner headers — expected 'Detail' / 'Gross Currency' columns" }] };
  }

  records.forEach((row, i) => {
    const line = i + 2;
    const type = (get(row, "type") ?? "").trim();
    const detail = (get(row, "detail") ?? "").trim();
    const dateRaw = (get(row, "date & time") ?? "").trim();

    if (type !== "Trade") {
      skipped.push({ line, message: `${type || "row"} (${detail || "—"}) — fiat movement, skipped` });
      return;
    }

    const m = detail.match(/^(Bought|Sold)\s+([\d.]+)\s+([A-Za-z]+)/);
    if (!m) {
      errors.push({ line, message: `Could not parse trade detail "${detail}"` });
      return;
    }
    const side = m[1].toLowerCase();
    const units = parseNumber(m[2]);
    const coin = m[3].toUpperCase();

    const timestamp = parseCoinCornerDate(dateRaw);
    if (timestamp == null) {
      errors.push({ line, message: `Unparseable date "${dateRaw}"` });
      return;
    }

    const gross = parseNumber(get(row, "gross"));
    const net = parseNumber(get(row, "net"));
    const fee = parseNumber(get(row, "fee")) ?? 0;
    const grossCurrency = (get(row, "gross currency") ?? "").trim().toUpperCase();
    const feeCurrency = (get(row, "fee currency") ?? grossCurrency).trim().toUpperCase();

    if (units == null || units <= 0 || gross == null || net == null || !grossCurrency) {
      errors.push({ line, message: `Invalid trade row: units=${units}, gross=${gross}, net=${net}` });
      return;
    }

    // Value of the BTC leg excluding fee: Gross for sells, |Net| for buys.
    const grossExclFee = side === "sold" ? Math.abs(gross) : Math.abs(net);

    const sourceRowId = createHash("sha256")
      .update(`${dateRaw}|${detail}|${gross}|${net}|${fee}`)
      .digest("hex")
      .slice(0, 24);

    const isNzd = grossCurrency === "NZD";
    legs.push({
      timestamp,
      type: side === "sold" ? "sell" : "buy",
      kind: "trade",
      coin,
      units,
      nzdValue: isNzd ? grossExclFee : null,
      nzdValueSource: isNzd ? "csv" : "pending",
      feeNzd: isNzd ? fee : 0,
      rawValue: isNzd ? null : grossExclFee,
      rawCurrency: isNzd ? null : grossCurrency,
      rawFeeValue: isNzd ? null : fee,
      rawFeeCurrency: isNzd ? null : feeCurrency,
      sourceRowId,
    });
  });

  return { legs, errors, skipped };
}

/** CoinCorner dates: "M/D/YYYY h:mm:ss AM/PM", treated as UTC. */
function parseCoinCornerDate(value: string): number | null {
  if (!value) return null;
  const m = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2}):(\d{2})\s*([AP]M)$/i);
  if (m) {
    const [, mo, d, y, h, min, s, ap] = m;
    let hour = Number(h) % 12;
    if (ap.toUpperCase() === "PM") hour += 12;
    return Date.UTC(Number(y), Number(mo) - 1, Number(d), hour, Number(min), Number(s));
  }
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : t;
}

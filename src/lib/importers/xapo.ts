import { createHash } from "node:crypto";
import { parse } from "csv-parse/sync";
import { parseNumber } from "./columnMaps";
import type { ParseResult, ParsedLeg, RowError } from "./types";

/**
 * XAPO BTC account statement:
 *   Processing Date/Time,Transaction Date/Time,Action Taken,Currency,Amount,
 *   BTC Spot/FX,USD Amount,Counterparty,Sub Description
 *
 * Times are treated as UTC. Mapping ("Amount" is signed BTC):
 * - Exchange BTC to USD / Exchange USD to BTC  -> trade at the given USD value
 *   (NZD via implied USD->NZD rate at resolution time)
 * - Subscription fee / Lightning network tx    -> spend (disposal) at USD value
 * - Daily BTC interest                          -> interest income at market value
 * - Card Cashback Redemption                    -> cashback income at USD value
 * - Received BTC / Transaction / Move to|from Savings -> own-wallet transfers, skipped
 *   (the cost pool is global across exchanges, so transfers don't change it)
 * - Daily USD interest                          -> fiat income, outside the crypto ledger, skipped
 */
export function parseXapo(content: string): ParseResult {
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

  if (get(records[0], "action taken") === undefined) {
    return { legs, errors: [{ line: 1, message: "Unrecognized XAPO headers — expected an 'Action Taken' column" }] };
  }

  records.forEach((row, i) => {
    const line = i + 2;
    const action = (get(row, "action taken") ?? "").trim();
    const currency = (get(row, "currency") ?? "").trim().toUpperCase();
    const amount = parseNumber(get(row, "amount"));
    const usdAmount = parseNumber(get(row, "usd amount"));
    const dateRaw = (get(row, "transaction date/time") ?? get(row, "processing date/time") ?? "").trim();

    const timestamp = parseXapoDate(dateRaw);
    if (timestamp == null) {
      errors.push({ line, message: `Unparseable date "${dateRaw}"` });
      return;
    }

    const lower = action.toLowerCase();
    const transfer =
      lower === "received btc" ||
      lower === "transaction" ||
      lower.startsWith("move to savings") ||
      lower.startsWith("move from savings");

    if (transfer) {
      skipped.push({ line, message: `${action} — own-wallet transfer, skipped` });
      return;
    }
    if (lower === "daily usd interest") {
      skipped.push({ line, message: "Daily USD interest — fiat income, outside the crypto ledger" });
      return;
    }
    if (currency !== "BTC" || amount == null || amount === 0) {
      skipped.push({ line, message: `${action} (${currency}) — no BTC movement, skipped` });
      return;
    }

    const sourceRowId = createHash("sha256")
      .update(`${get(row, "processing date/time")}|${action}|${amount}|${usdAmount}`)
      .digest("hex")
      .slice(0, 24);

    const units = Math.abs(amount);
    const usd = usdAmount != null ? Math.abs(usdAmount) : null;
    const base: Omit<ParsedLeg, "type" | "kind"> = {
      timestamp,
      coin: "BTC",
      units,
      nzdValue: null,
      nzdValueSource: "pending",
      feeNzd: 0,
      rawValue: usd,
      rawCurrency: usd != null && usd > 0 ? "USD" : null,
      rawFeeValue: null,
      rawFeeCurrency: null,
      sourceRowId,
      notes: action,
    };

    if (lower === "exchange btc to usd") {
      legs.push({ ...base, type: "sell", kind: "trade" });
    } else if (lower === "exchange usd to btc") {
      legs.push({ ...base, type: "buy", kind: "trade" });
    } else if (lower === "daily btc interest") {
      legs.push({ ...base, type: "buy", kind: "interest" });
    } else if (lower === "card cashback redemption") {
      legs.push({ ...base, type: "buy", kind: "cashback" });
    } else if (lower === "subscription fee" || lower === "lightning network transaction") {
      if (amount > 0) {
        skipped.push({ line, message: `${action} with positive amount — skipped` });
        return;
      }
      legs.push({ ...base, type: "sell", kind: "spend" });
    } else {
      errors.push({ line, message: `Unknown XAPO action "${action}" (${amount} BTC) — add manually if taxable` });
    }
  });

  return { legs, errors, skipped };
}

/** XAPO times: "YYYY-MM-DD HH:mm:ss", treated as UTC. */
function parseXapoDate(value: string): number | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(value)) {
    const t = Date.parse(value.replace(" ", "T") + "Z");
    return Number.isNaN(t) ? null : t;
  }
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : t;
}

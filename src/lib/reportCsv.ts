import { getLedger, loadAllTransactionsOrdered } from "./ledger";
import {
  formatNzDate,
  formatNzDateTime,
  taxYearEnd,
  taxYearLabel,
  taxYearStart,
} from "./taxYear";
import type { Holding } from "./types";

const platformLabel: Record<string, string> = {
  easycrypto: "EasyCrypto",
  kraken: "Kraken",
  stacked: "Stacked",
  xapo: "Xapo",
  wirex: "Wirex",
  binance: "Binance",
  coincorner: "CoinCorner",
  manual: "Manual",
};

// --- CSV primitives -------------------------------------------------------
function esc(v: string | number): string {
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function row(...cells: (string | number)[]): string {
  return cells.map(esc).join(",");
}
const nzd = (n: number) => n.toFixed(2);
const wac = (n: number) => n.toFixed(4);
function units(n: number): string {
  let s = n.toFixed(8);
  if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
  return s;
}

function holdingsSorted(m: Map<string, Holding> | undefined): Holding[] {
  return [...(m?.values() ?? [])]
    .filter((h) => Math.abs(h.units) > 1e-12)
    .sort((a, b) => b.totalCost - a.totalCost);
}

/**
 * Build a per-financial-year working-paper CSV: opening balances, every
 * transaction with its running weighted-average-cost working, and the
 * year-end calculation. All numbers flow from `computeLedger`.
 */
export function buildYearCsv(year: number): string {
  const txRows = loadAllTransactionsOrdered();
  const byId = new Map(txRows.map((r) => [r.id, r]));

  const start = taxYearStart(year);
  const end = taxYearEnd(year);
  // snapshot(T) = state of all transactions strictly before T
  const ledger = getLedger([start, end]);
  const opening = ledger.snapshots.get(start);
  const closing = ledger.snapshots.get(end);

  const yearEntries = ledger.entries.filter((e) => e.timestamp >= start && e.timestamp < end);

  const disposals = ledger.disposals.filter((d) => d.timestamp >= start && d.timestamp < end);
  const totalProceeds = disposals.reduce((s, d) => s + d.proceeds, 0);
  const totalCostBasis = disposals.reduce((s, d) => s + d.costBasis, 0);
  const totalGain = disposals.reduce((s, d) => s + d.gain, 0);

  const incomeRows = txRows.filter(
    (r) =>
      (r.kind === "interest" || r.kind === "cashback") &&
      r.type === "buy" &&
      r.nzdValue != null &&
      r.timestamp >= start &&
      r.timestamp < end
  );
  const totalIncome = incomeRows.reduce((s, r) => s + (r.nzdValue ?? 0), 0);

  const lines: string[] = [];
  lines.push(row("Crypto Tax NZ"));
  lines.push(row("Tax year", taxYearLabel(year)));

  // --- Opening balances ---
  lines.push(row(`OPENING BALANCES (as at 1 Apr ${year - 1})`));
  lines.push(row("Coin", "Units", "Total cost (NZD)", "WAC (NZD/unit)"));
  let openingTotal = 0;
  const openingHoldings = holdingsSorted(opening);
  if (openingHoldings.length === 0) lines.push(row("(none)", "", "", ""));
  for (const h of openingHoldings) {
    lines.push(row(h.coin, units(h.units), nzd(h.totalCost), wac(h.wac)));
    openingTotal += h.totalCost;
  }
  lines.push(row("Opening total cost basis", "", nzd(openingTotal), ""));
  lines.push("");

  // --- Transactions with running WAC working ---
  lines.push(row("TRANSACTIONS"));
  lines.push(
    row(
      "Date (NZ)",
      "Platform",
      "Type",
      "Kind",
      "Coin",
      "Units",
      "NZD value (excl fee)",
      "Fee (NZD)",
      "WAC before",
      "Units held before",
      "Cost basis of sale",
      "Proceeds",
      "Gain / loss",
      "Units held after",
      "Cost pool after (NZD)",
      "WAC after",
      "Note"
    )
  );
  for (const e of yearEntries) {
    const tx = byId.get(e.txId);
    lines.push(
      row(
        formatNzDateTime(e.timestamp),
        tx ? platformLabel[tx.source] ?? tx.source : "",
        e.type,
        tx?.kind ?? "",
        e.coin,
        units(e.units),
        e.nzdValue == null ? "" : nzd(e.nzdValue),
        nzd(e.feeNzd),
        wac(e.wacBefore),
        units(e.unitsBefore),
        e.costBasis != null ? nzd(e.costBasis) : "",
        e.proceeds != null ? nzd(e.proceeds) : "",
        e.gain != null ? nzd(e.gain) : "",
        units(e.unitsAfter),
        nzd(e.costAfter),
        wac(e.wacAfter),
        e.excluded ? "EXCLUDED — NZD value unresolved" : tx?.kind === "opening" ? "Opening position" : ""
      )
    );
  }
  if (yearEntries.length === 0) lines.push(row("(no transactions this year)"));
  lines.push("");

  // --- Income ---
  lines.push(row("INCOME — crypto received as interest / cashback (taxable at market value)"));
  if (incomeRows.length === 0) {
    lines.push(row("(none)"));
  } else {
    lines.push(row("Date (NZ)", "Platform", "Kind", "Coin", "Units", "NZD value"));
    for (const r of incomeRows) {
      lines.push(
        row(
          formatNzDate(r.timestamp),
          platformLabel[r.source] ?? r.source,
          r.kind,
          r.coin,
          units(r.units),
          nzd(r.nzdValue ?? 0)
        )
      );
    }
    lines.push(row("Total income", "", "", "", "", nzd(totalIncome)));
  }
  lines.push("");

  // --- Year-end calculation ---
  lines.push(row("YEAR-END CALCULATION"));
  lines.push(row("Disposals", String(disposals.length)));
  lines.push(row("Total proceeds (NZD)", nzd(totalProceeds)));
  lines.push(row("Total cost basis (NZD)", nzd(totalCostBasis)));
  lines.push(row("Realised gain / loss (NZD)", nzd(totalGain)));
  lines.push(row("Plus income (NZD)", nzd(totalIncome)));
  lines.push(row("NET TAXABLE (NZD)", nzd(totalGain + totalIncome)));
  lines.push("");

  // --- Closing balances ---
  lines.push(row(`CLOSING BALANCES (as at 31 Mar ${year})`));
  lines.push(row("Coin", "Units", "Total cost (NZD)", "WAC (NZD/unit)"));
  let closingTotal = 0;
  const closingHoldings = holdingsSorted(closing);
  if (closingHoldings.length === 0) lines.push(row("(none)", "", "", ""));
  for (const h of closingHoldings) {
    lines.push(row(h.coin, units(h.units), nzd(h.totalCost), wac(h.wac)));
    closingTotal += h.totalCost;
  }
  lines.push(row("Closing total cost basis", "", nzd(closingTotal), ""));

  // --- Warnings, if any affect this year ---
  const yearWarnings = ledger.warnings.filter((w) => w.timestamp >= start && w.timestamp < end);
  if (yearWarnings.length > 0) {
    lines.push("");
    lines.push(row("WARNINGS (figures may be incomplete)"));
    for (const w of yearWarnings) {
      lines.push(
        row(
          w.kind === "oversell"
            ? `Oversell on ${formatNzDate(w.timestamp)}: sold ${units(w.unitsSold)} ${w.coin} but only ${units(w.unitsHeld)} held — a prior acquisition is likely missing`
            : `Unresolved NZD value on ${formatNzDate(w.timestamp)}: ${w.coin} — excluded from the figures`
        )
      );
    }
  }

  return lines.join("\r\n") + "\r\n";
}

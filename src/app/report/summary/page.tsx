import Link from "next/link";
import { redirect } from "next/navigation";
import { getLedger, loadAllTransactionsOrdered } from "@/lib/ledger";
import { taxYearEnd, taxYearLabel, taxYearOf, taxYearStart } from "@/lib/taxYear";
import { fmtNzd, fmtNzdSigned, fmtUnits } from "@/lib/format";
import WarningBanner from "@/components/WarningBanner";

export const dynamic = "force-dynamic";

export const metadata = { title: "Year-End Summary" };

interface YearRow {
  year: number;
  disposals: number;
  totalSales: number; // proceeds
  totalCostBasis: number; // cost basis of those sales
  gain: number;
  income: number;
  netTaxable: number;
  closingCostBasis: number; // cost basis of holdings still held at year end
  bought: [string, number][]; // units acquired that year, per coin (excl. opening seeds)
  sold: [string, number][]; // units disposed that year, per coin
}

function sortedUnits(m: Map<string, number>): [string, number][] {
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

function UnitsCell({ entries }: { entries: [string, number][] }) {
  if (entries.length === 0) return <td className="px-3 py-2 text-right text-zinc-600">—</td>;
  return (
    <td className="px-3 py-2 text-right tabular-nums align-top">
      {entries.map(([coin, u]) => (
        <div key={coin} className="whitespace-nowrap">
          {fmtUnits(u)} <span className="text-zinc-400">{coin}</span>
        </div>
      ))}
    </td>
  );
}

export default function SummaryPage() {
  const rows = loadAllTransactionsOrdered();
  if (rows.length === 0) redirect("/");

  const years = [...new Set(rows.map((r) => taxYearOf(r.timestamp)))].sort((a, b) => a - b);

  // One ledger pass, with a holdings snapshot captured at each year end.
  const snapshotAts = years.map((y) => taxYearEnd(y) - 1);
  const ledger = getLedger(snapshotAts);

  const yearRows: YearRow[] = years.map((year) => {
    const start = taxYearStart(year);
    const end = taxYearEnd(year);

    const disposals = ledger.disposals.filter((d) => d.timestamp >= start && d.timestamp < end);
    const totalSales = disposals.reduce((s, d) => s + d.proceeds, 0);
    const totalCostBasis = disposals.reduce((s, d) => s + d.costBasis, 0);
    const gain = disposals.reduce((s, d) => s + d.gain, 0);

    const income = rows
      .filter(
        (r) =>
          (r.kind === "interest" || r.kind === "cashback") &&
          r.type === "buy" &&
          r.nzdValue != null &&
          r.timestamp >= start &&
          r.timestamp < end
      )
      .reduce((s, r) => s + (r.nzdValue ?? 0), 0);

    const snapshot = ledger.snapshots.get(end - 1);
    const closingCostBasis = snapshot
      ? [...snapshot.values()].reduce((s, h) => s + h.totalCost, 0)
      : 0;

    // Units bought (acquisitions, excluding opening-position seeds) and sold per coin.
    const boughtByCoin = new Map<string, number>();
    const soldByCoin = new Map<string, number>();
    for (const r of rows) {
      if (r.timestamp < start || r.timestamp >= end) continue;
      if (r.type === "buy" && r.kind !== "opening") {
        boughtByCoin.set(r.coin, (boughtByCoin.get(r.coin) ?? 0) + r.units);
      } else if (r.type === "sell") {
        soldByCoin.set(r.coin, (soldByCoin.get(r.coin) ?? 0) + r.units);
      }
    }

    return {
      year,
      disposals: disposals.length,
      totalSales,
      totalCostBasis,
      gain,
      income,
      netTaxable: gain + income,
      closingCostBasis,
      bought: sortedUnits(boughtByCoin),
      sold: sortedUnits(soldByCoin),
    };
  });

  const totals = yearRows.reduce(
    (acc, r) => ({
      totalSales: acc.totalSales + r.totalSales,
      totalCostBasis: acc.totalCostBasis + r.totalCostBasis,
      gain: acc.gain + r.gain,
      income: acc.income + r.income,
      netTaxable: acc.netTaxable + r.netTaxable,
    }),
    { totalSales: 0, totalCostBasis: 0, gain: 0, income: 0, netTaxable: 0 }
  );

  return (
    // Break out of the app's centered max-w-5xl container so the wide table fits
    // without horizontal scroll (capped at max-w-7xl, re-centered).
    <div className="mx-[calc(50%-50vw)] w-screen px-4 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <h1 className="text-2xl font-semibold">Year-End Summary</h1>
        <Link href={`/report/${years[years.length - 1]}`} className="text-sm text-blue-400 underline">
          Detailed reports →
        </Link>
      </div>

      <p className="mb-6 max-w-2xl text-sm text-zinc-400">
        Each NZ tax year (1 April – 31 March), with total sale proceeds, the weighted-average cost basis of
        what was sold, and the resulting gain or loss. Income is crypto received as interest or cashback,
        taxed at market value on receipt; net taxable is gain/loss plus income (NZ revenue account).
      </p>

      <WarningBanner warnings={ledger.warnings} />

      <div className="overflow-x-auto">
        <table className="w-full bg-zinc-900 rounded-md border border-zinc-800 text-sm">
          <thead>
            <tr className="text-left text-zinc-400 border-b border-zinc-800">
              <th className="px-3 py-2 font-medium">Tax year</th>
              <th className="px-3 py-2 font-medium text-right">Disposals</th>
              <th className="px-3 py-2 font-medium text-right">Crypto bought</th>
              <th className="px-3 py-2 font-medium text-right">Crypto sold</th>
              <th className="px-3 py-2 font-medium text-right">Total sales</th>
              <th className="px-3 py-2 font-medium text-right">Total cost basis</th>
              <th className="px-3 py-2 font-medium text-right">Gain / loss</th>
              <th className="px-3 py-2 font-medium text-right">Income</th>
              <th className="px-3 py-2 font-medium text-right">Net taxable</th>
              <th className="px-3 py-2 font-medium text-right">Closing holdings cost</th>
            </tr>
          </thead>
          <tbody>
            {yearRows.map((r) => (
              <tr key={r.year} className="border-b border-zinc-800/70 last:border-0 align-top">
                <td className="px-3 py-2 whitespace-nowrap">
                  <Link href={`/report/${r.year}`} className="text-blue-400 hover:underline" title={taxYearLabel(r.year)}>
                    FY{r.year}
                  </Link>
                  <a href={`/report/${r.year}/export`} className="ml-2 text-xs text-zinc-500 hover:text-blue-400 underline">
                    CSV
                  </a>
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-zinc-400">{r.disposals}</td>
                <UnitsCell entries={r.bought} />
                <UnitsCell entries={r.sold} />
                <td className="px-3 py-2 text-right tabular-nums">{fmtNzd(r.totalSales)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{fmtNzd(r.totalCostBasis)}</td>
                <td className={`px-3 py-2 text-right tabular-nums font-medium ${r.gain >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                  {fmtNzdSigned(r.gain)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{r.income > 0 ? fmtNzd(r.income) : "—"}</td>
                <td className={`px-3 py-2 text-right tabular-nums font-medium ${r.netTaxable >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                  {fmtNzdSigned(r.netTaxable)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-zinc-400">{fmtNzd(r.closingCostBasis)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-zinc-800 font-medium">
              <td className="px-3 py-2" colSpan={4}>All years</td>
              <td className="px-3 py-2 text-right tabular-nums">{fmtNzd(totals.totalSales)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{fmtNzd(totals.totalCostBasis)}</td>
              <td className={`px-3 py-2 text-right tabular-nums ${totals.gain >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                {fmtNzdSigned(totals.gain)}
              </td>
              <td className="px-3 py-2 text-right tabular-nums">{totals.income > 0 ? fmtNzd(totals.income) : "—"}</td>
              <td className={`px-3 py-2 text-right tabular-nums ${totals.netTaxable >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                {fmtNzdSigned(totals.netTaxable)}
              </td>
              <td className="px-3 py-2"></td>
            </tr>
          </tfoot>
        </table>
      </div>

      <p className="mt-4 text-xs text-zinc-500">
        Total sales − total cost basis = gain/loss for each year. Crypto bought / sold are the units
        acquired and disposed that year per coin (crypto-to-crypto trades count on both sides; opening
        starting-position seeds are excluded from &ldquo;bought&rdquo;). Closing holdings cost is the
        weighted-average cost basis of coins still held at 31 March, carried into the next year.
        This is a calculation aid, not tax advice.
      </p>
      </div>
    </div>
  );
}

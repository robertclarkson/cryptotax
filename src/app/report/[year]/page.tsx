import Link from "next/link";
import { notFound } from "next/navigation";
import { getLedger, loadAllTransactionsOrdered } from "@/lib/ledger";
import {
  formatNzDate,
  taxYearEnd,
  taxYearLabel,
  taxYearOf,
  taxYearStart,
} from "@/lib/taxYear";
import { fmtNzd, fmtNzdSigned, fmtUnits } from "@/lib/format";
import WarningBanner from "@/components/WarningBanner";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ year: string }> }) {
  const { year } = await params;
  return { title: `Tax Report FY${year}` };
}

const kindLabel: Record<string, string> = {
  interest: "Interest",
  cashback: "Cashback",
};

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

export default async function ReportPage({ params }: { params: Promise<{ year: string }> }) {
  const { year: yearStr } = await params;
  const year = Number(yearStr);
  if (!Number.isInteger(year) || year < 2009 || year > 2100) notFound();

  const rows = loadAllTransactionsOrdered();
  const years = [...new Set(rows.map((r) => taxYearOf(r.timestamp)))].sort((a, b) => b - a);

  // Disposal records don't carry the source; look it up from the transaction rows.
  const sourceById = new Map(rows.map((r) => [r.id, r.source]));

  const start = taxYearStart(year);
  const end = taxYearEnd(year);
  const snapshotAt = end - 1; // state as at 31 March, 11:59:59.999pm NZ time
  const ledger = getLedger([snapshotAt]);

  const disposals = ledger.disposals.filter((d) => d.timestamp >= start && d.timestamp < end);
  const totalGain = disposals.reduce((s, d) => s + d.gain, 0);
  const totalProceeds = disposals.reduce((s, d) => s + d.proceeds, 0);
  const totalCostBasis = disposals.reduce((s, d) => s + d.costBasis, 0);

  // Total units sold per coin (cross-coin sums would be meaningless).
  const unitsSoldByCoin = new Map<string, number>();
  for (const d of disposals) {
    unitsSoldByCoin.set(d.coin, (unitsSoldByCoin.get(d.coin) ?? 0) + d.units);
  }
  const unitsSold = [...unitsSoldByCoin.entries()].sort((a, b) => b[1] - a[1]);

  // This year's disposals broken down by the platform each occurred on.
  const platformAgg = new Map<
    string,
    { costBasis: number; proceeds: number; gain: number; sold: Map<string, number> }
  >();
  for (const d of disposals) {
    const source = sourceById.get(d.txId) ?? "unknown";
    const p =
      platformAgg.get(source) ??
      { costBasis: 0, proceeds: 0, gain: 0, sold: new Map<string, number>() };
    p.costBasis += d.costBasis;
    p.proceeds += d.proceeds;
    p.gain += d.gain;
    p.sold.set(d.coin, (p.sold.get(d.coin) ?? 0) + d.units);
    platformAgg.set(source, p);
  }
  const platformRows = [...platformAgg.entries()]
    .map(([source, p]) => ({
      source,
      sold: [...p.sold.entries()].sort((a, b) => b[1] - a[1]),
      costBasis: p.costBasis,
      proceeds: p.proceeds,
      gain: p.gain,
    }))
    .sort((a, b) => b.proceeds - a.proceeds);

  // Crypto received as income (interest, cashback): taxable at market value on receipt
  const incomeRows = rows.filter(
    (r) =>
      (r.kind === "interest" || r.kind === "cashback") &&
      r.type === "buy" &&
      r.timestamp >= start &&
      r.timestamp < end
  );
  const incomeByKind = new Map<string, { count: number; total: number; unresolved: number }>();
  for (const r of incomeRows) {
    const g = incomeByKind.get(r.kind) ?? { count: 0, total: 0, unresolved: 0 };
    g.count++;
    if (r.nzdValue == null) g.unresolved++;
    else g.total += r.nzdValue;
    incomeByKind.set(r.kind, g);
  }
  const totalIncome = [...incomeByKind.values()].reduce((s, g) => s + g.total, 0);
  const netTaxable = totalGain + totalIncome;

  const yearWarnings = ledger.warnings.filter(
    (w) => !("timestamp" in w) || w.timestamp < end
  );

  const holdings = [...(ledger.snapshots.get(snapshotAt)?.values() ?? [])]
    .filter((h) => Math.abs(h.units) > 1e-12)
    .sort((a, b) => b.totalCost - a.totalCost);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-baseline gap-3">
          <h1 className="text-2xl font-semibold">Tax Report</h1>
          <Link href="/report/summary" className="text-sm text-blue-400 underline">
            All years
          </Link>
          <a href={`/report/${year}/export`} className="text-sm text-blue-400 underline">
            Download CSV
          </a>
        </div>
        <div className="flex gap-2 text-sm">
          {years.map((y) => (
            <Link
              key={y}
              href={`/report/${y}`}
              className={`rounded-md px-3 py-1.5 border ${
                y === year ? "bg-zinc-100 text-zinc-900 border-transparent" : "bg-zinc-900 border-zinc-700 hover:bg-zinc-800"
              }`}
            >
              FY{y}
            </Link>
          ))}
        </div>
      </div>

      <h2 className="text-lg text-zinc-400 mb-6 print:text-black">{taxYearLabel(year)}</h2>

      <WarningBanner warnings={yearWarnings} />

      <div className="mb-8 grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-md border border-zinc-800 bg-zinc-900 p-4">
          <p className="text-sm text-zinc-400">Net taxable crypto income</p>
          <p className={`text-2xl font-semibold tabular-nums ${netTaxable >= 0 ? "text-emerald-400" : "text-red-400"}`}>
            {fmtNzdSigned(netTaxable)}
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            Disposal gains/losses + crypto received as income. NZ taxes crypto on revenue account —
            include this in your IR3 as income, not capital gains.
          </p>
        </div>
        <div className="rounded-md border border-zinc-800 bg-zinc-900 p-4">
          <p className="text-sm text-zinc-400">Realized gains/losses on disposals</p>
          <p className="text-2xl font-semibold tabular-nums">{fmtNzdSigned(totalGain)}</p>
          <p className="mt-1 text-xs text-zinc-400">
            {disposals.length} disposal{disposals.length === 1 ? "" : "s"} · proceeds {fmtNzd(totalProceeds)} −
            cost basis {fmtNzd(totalCostBasis)}
          </p>
        </div>
        <div className="rounded-md border border-zinc-800 bg-zinc-900 p-4">
          <p className="text-sm text-zinc-400">Crypto received as income</p>
          <p className="text-2xl font-semibold tabular-nums">{fmtNzd(totalIncome)}</p>
          <p className="mt-1 text-xs text-zinc-400">
            {[...incomeByKind.entries()]
              .map(([k, g]) => `${kindLabel[k] ?? k}: ${fmtNzd(g.total)} (${g.count}×)`)
              .join(" · ") || "None this year"}
          </p>
        </div>
      </div>

      {[...incomeByKind.values()].some((g) => g.unresolved > 0) && (
        <p className="mb-6 text-sm text-amber-300">
          Some income transactions still lack an NZD value and are not included above — resolve them on
          the <Link href="/prices" className="underline">Prices page</Link>.
        </p>
      )}

      <section className="mb-10">
        <h3 className="text-lg font-semibold mb-3">Disposals</h3>
        {disposals.length === 0 ? (
          <p className="text-sm text-zinc-400">No disposals in this tax year.</p>
        ) : (
          <table className="w-full bg-zinc-900 rounded-md border border-zinc-800 text-sm">
            <thead>
              <tr className="text-left text-zinc-400 border-b border-zinc-800">
                <th className="px-3 py-2 font-medium">Date (NZ)</th>
                <th className="px-3 py-2 font-medium">Coin</th>
                <th className="px-3 py-2 font-medium">Platform</th>
                <th className="px-3 py-2 font-medium text-right">Units</th>
                <th className="px-3 py-2 font-medium text-right">Proceeds</th>
                <th className="px-3 py-2 font-medium text-right">WAC</th>
                <th className="px-3 py-2 font-medium text-right">Cost basis</th>
                <th className="px-3 py-2 font-medium text-right">Gain / loss</th>
              </tr>
            </thead>
            <tbody>
              {disposals.map((d) => (
                <tr key={d.txId} className="border-b border-zinc-800/70 last:border-0">
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    <Link href={`/transactions/${d.txId}`} className="text-blue-400 hover:underline print:text-black print:no-underline">
                      {formatNzDate(d.timestamp)}
                    </Link>
                  </td>
                  <td className="px-3 py-1.5 font-medium">{d.coin}</td>
                  <td className="px-3 py-1.5 text-zinc-400">
                    {(() => {
                      const s = sourceById.get(d.txId);
                      return s ? platformLabel[s] ?? s : "—";
                    })()}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{fmtUnits(d.units)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{fmtNzd(d.proceeds)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{fmtNzd(d.wacAtSale)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{fmtNzd(d.costBasis)}</td>
                  <td className={`px-3 py-1.5 text-right tabular-nums font-medium ${d.gain >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                    {fmtNzdSigned(d.gain)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-zinc-800 font-medium align-top">
                <td className="px-3 py-2" colSpan={3}>Total</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {unitsSold.map(([coin, u]) => (
                    <div key={coin} className="whitespace-nowrap">
                      {fmtUnits(u)} {coin}
                    </div>
                  ))}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{fmtNzd(totalProceeds)}</td>
                <td></td>
                <td className="px-3 py-2 text-right tabular-nums">{fmtNzd(totalCostBasis)}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${totalGain >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                  {fmtNzdSigned(totalGain)}
                </td>
              </tr>
            </tfoot>
          </table>
        )}
      </section>

      <section className="mb-10">
        <h3 className="text-lg font-semibold mb-3">Holdings as at 31 March {year}</h3>
        {holdings.length === 0 ? (
          <p className="text-sm text-zinc-400">No holdings at year end.</p>
        ) : (
          <table className="w-full bg-zinc-900 rounded-md border border-zinc-800 text-sm max-w-2xl">
            <thead>
              <tr className="text-left text-zinc-400 border-b border-zinc-800">
                <th className="px-3 py-2 font-medium">Coin</th>
                <th className="px-3 py-2 font-medium text-right">Units</th>
                <th className="px-3 py-2 font-medium text-right">Avg cost (WAC)</th>
                <th className="px-3 py-2 font-medium text-right">Cost basis</th>
              </tr>
            </thead>
            <tbody>
              {holdings.map((h) => (
                <tr key={h.coin} className="border-b border-zinc-800/70 last:border-0">
                  <td className="px-3 py-1.5 font-medium">{h.coin}</td>
                  <td className={`px-3 py-1.5 text-right tabular-nums ${h.units < 0 ? "text-red-400" : ""}`}>{fmtUnits(h.units)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{fmtNzd(h.wac)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{fmtNzd(h.totalCost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="mb-10">
        <h3 className="text-lg font-semibold mb-3">By platform</h3>
        {platformRows.length === 0 ? (
          <p className="text-sm text-zinc-400">No disposals in this tax year.</p>
        ) : (
          <table className="w-full bg-zinc-900 rounded-md border border-zinc-800 text-sm max-w-3xl">
            <thead>
              <tr className="text-left text-zinc-400 border-b border-zinc-800">
                <th className="px-3 py-2 font-medium">Platform</th>
                <th className="px-3 py-2 font-medium text-right">Sold</th>
                <th className="px-3 py-2 font-medium text-right">Cost basis</th>
                <th className="px-3 py-2 font-medium text-right">Proceeds</th>
                <th className="px-3 py-2 font-medium text-right">Gain / loss</th>
              </tr>
            </thead>
            <tbody>
              {platformRows.map((p) => (
                <tr key={p.source} className="border-b border-zinc-800/70 last:border-0 align-top">
                  <td className="px-3 py-2 whitespace-nowrap">{platformLabel[p.source] ?? p.source}</td>
                  <td className="px-3 py-2 text-right tabular-nums align-top">
                    {p.sold.map(([coin, u]) => (
                      <div key={coin} className="whitespace-nowrap">
                        {fmtUnits(u)} <span className="text-zinc-400">{coin}</span>
                      </div>
                    ))}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtNzd(p.costBasis)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtNzd(p.proceeds)}</td>
                  <td className={`px-3 py-2 text-right tabular-nums font-medium ${p.gain >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                    {fmtNzdSigned(p.gain)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-zinc-800 font-medium">
                <td className="px-3 py-2" colSpan={2}>All platforms</td>
                <td className="px-3 py-2 text-right tabular-nums">{fmtNzd(totalCostBasis)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{fmtNzd(totalProceeds)}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${totalGain >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                  {fmtNzdSigned(totalGain)}
                </td>
              </tr>
            </tfoot>
          </table>
        )}
      </section>

      <p className="text-xs text-zinc-400 print:text-zinc-400">
        Weighted average cost method · acquisition fees capitalized, disposal fees deducted from proceeds ·
        tax year boundaries at midnight 1 April, Pacific/Auckland. This is a calculation aid, not tax advice.
      </p>
    </div>
  );
}

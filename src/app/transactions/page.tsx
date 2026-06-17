import Link from "next/link";
import { asc } from "drizzle-orm";
import { db } from "@/db";
import { transactions } from "@/db/schema";
import { fmtNzd, fmtNzdSigned, fmtUnits } from "@/lib/format";
import { formatNzDateTime, taxYearOf } from "@/lib/taxYear";
import { getLedger } from "@/lib/ledger";
import { deleteTransaction } from "./actions";
import ConfirmButton from "@/components/ConfirmButton";

export const dynamic = "force-dynamic";

export const metadata = { title: "Transactions" };

const sourceBadge: Record<string, string> = {
  csv: "bg-zinc-800 text-zinc-300",
  coingecko: "bg-blue-900 text-blue-300",
  manual: "bg-purple-900 text-purple-300",
  pending: "bg-amber-900 text-amber-200",
};

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ coin?: string; type?: string; source?: string; year?: string }>;
}) {
  const params = await searchParams;
  let rows = db.select().from(transactions).orderBy(asc(transactions.timestamp), asc(transactions.id)).all();

  // Per-transaction running-WAC working, straight from the ledger engine.
  const entryById = new Map(getLedger().entries.map((e) => [e.txId, e]));

  const coins = [...new Set(rows.map((r) => r.coin))].sort();
  const years = [...new Set(rows.map((r) => taxYearOf(r.timestamp)))].sort((a, b) => b - a);

  if (params.coin) rows = rows.filter((r) => r.coin === params.coin);
  if (params.type) rows = rows.filter((r) => r.type === params.type);
  if (params.source) rows = rows.filter((r) => r.source === params.source);
  if (params.year) rows = rows.filter((r) => taxYearOf(r.timestamp) === Number(params.year));

  return (
    // Break out of the centered container so the wide working-table fits.
    <div className="mx-[calc(50%-50vw)] w-screen px-4 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
      <div className="mb-2 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Transactions</h1>
        <div className="flex items-center gap-4">
          <Link href="/transactions/opening" className="text-sm text-blue-400 underline">
            Starting position
          </Link>
          <Link
            href="/transactions/new"
            className="rounded-md bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-white"
          >
            Add transaction
          </Link>
        </div>
      </div>
      <p className="mb-6 max-w-3xl text-sm text-zinc-400">
        The right-hand columns show the weighted-average-cost working per coin. The WAC moves only on
        acquisitions (buys, and interest/cashback received) — a sell removes units at the current WAC, so
        it leaves the average unchanged. Filter by a single coin to read its running WAC cleanly.
      </p>

      <form method="get" className="mb-4 flex flex-wrap gap-3 text-sm">
        <select name="coin" defaultValue={params.coin ?? ""} className="rounded-md border border-zinc-700 px-2 py-1.5 bg-zinc-800">
          <option value="">All coins</option>
          {coins.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select name="type" defaultValue={params.type ?? ""} className="rounded-md border border-zinc-700 px-2 py-1.5 bg-zinc-800">
          <option value="">Buy &amp; sell</option>
          <option value="buy">Buy</option>
          <option value="sell">Sell</option>
        </select>
        <select name="source" defaultValue={params.source ?? ""} className="rounded-md border border-zinc-700 px-2 py-1.5 bg-zinc-800">
          <option value="">All sources</option>
          <option value="easycrypto">EasyCrypto</option>
          <option value="kraken">Kraken</option>
          <option value="stacked">Stacked</option>
          <option value="xapo">XAPO</option>
          <option value="wirex">Wirex</option>
          <option value="binance">Binance</option>
          <option value="coincorner">CoinCorner</option>
          <option value="manual">Manual</option>
        </select>
        <select name="year" defaultValue={params.year ?? ""} className="rounded-md border border-zinc-700 px-2 py-1.5 bg-zinc-800">
          <option value="">All tax years</option>
          {years.map((y) => (
            <option key={y} value={y}>FY{y}</option>
          ))}
        </select>
        <button className="rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 hover:bg-zinc-700">Filter</button>
        {(params.coin || params.type || params.source || params.year) && (
          <Link href="/transactions" className="self-center text-blue-400 underline">Clear</Link>
        )}
      </form>

      <div className="overflow-x-auto">
      <table className="w-full bg-zinc-900 rounded-md border border-zinc-800 text-sm">
        <thead>
          <tr className="text-left text-zinc-400 border-b border-zinc-800">
            <th className="px-3 py-2 font-medium">Date (NZ)</th>
            <th className="px-3 py-2 font-medium">Type</th>
            <th className="px-3 py-2 font-medium">Coin</th>
            <th className="px-3 py-2 font-medium text-right">Units</th>
            <th className="px-3 py-2 font-medium text-right">NZD value</th>
            <th className="px-3 py-2 font-medium text-right">Fee</th>
            <th className="px-3 py-2 font-medium text-right border-l border-zinc-800">WAC before</th>
            <th className="px-3 py-2 font-medium text-right">Cost basis</th>
            <th className="px-3 py-2 font-medium text-right">Gain / loss</th>
            <th className="px-3 py-2 font-medium text-right">Held after</th>
            <th className="px-3 py-2 font-medium text-right">WAC after</th>
            <th className="px-3 py-2 font-medium border-l border-zinc-800">Source</th>
            <th className="px-3 py-2 font-medium">From</th>
            <th className="px-3 py-2 font-medium"></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={`border-b border-zinc-800/70 last:border-0 ${r.nzdValue == null ? "bg-amber-950/40" : ""}`}>
              <td className="px-3 py-2 whitespace-nowrap">
                <Link href={`/transactions/${r.id}`} className="text-blue-400 hover:underline">
                  {formatNzDateTime(r.timestamp)}
                </Link>
              </td>
              <td className={`px-3 py-2 font-medium ${r.type === "buy" ? "text-emerald-400" : "text-red-400"}`}>
                {r.type}
              </td>
              <td className="px-3 py-2 font-medium">
                {r.coin}
                {r.counterpartId != null && <span className="ml-1 text-xs text-zinc-500" title="Part of a crypto-to-crypto trade">⇄</span>}
                {r.kind !== "trade" && (
                  <span className="ml-1 rounded bg-zinc-800 px-1 py-0.5 text-xs text-zinc-400">{r.kind}</span>
                )}
              </td>
              <td className="px-3 py-2 text-right tabular-nums">{fmtUnits(r.units)}</td>
              <td className="px-3 py-2 text-right tabular-nums">
                {r.nzdValue == null ? <span className="text-amber-400">pending</span> : fmtNzd(r.nzdValue)}
              </td>
              <td className="px-3 py-2 text-right tabular-nums">{fmtNzd(r.feeNzd)}</td>
              {(() => {
                const e = entryById.get(r.id);
                if (!e || e.excluded) {
                  return (
                    <>
                      <td className="px-3 py-2 text-right tabular-nums text-zinc-600 border-l border-zinc-800/70">—</td>
                      <td className="px-3 py-2 text-right tabular-nums text-zinc-600">—</td>
                      <td className="px-3 py-2 text-right tabular-nums text-zinc-600">—</td>
                      <td className="px-3 py-2 text-right tabular-nums text-zinc-600">—</td>
                      <td className="px-3 py-2 text-right tabular-nums text-zinc-600">—</td>
                    </>
                  );
                }
                return (
                  <>
                    <td className="px-3 py-2 text-right tabular-nums text-zinc-400 border-l border-zinc-800/70">{fmtNzd(e.wacBefore)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-zinc-400">{e.costBasis != null ? fmtNzd(e.costBasis) : ""}</td>
                    <td className={`px-3 py-2 text-right tabular-nums ${e.gain != null ? (e.gain >= 0 ? "text-emerald-400" : "text-red-400") : ""}`}>
                      {e.gain != null ? fmtNzdSigned(e.gain) : ""}
                    </td>
                    <td className={`px-3 py-2 text-right tabular-nums ${e.unitsAfter < 0 ? "text-red-400" : ""}`}>{fmtUnits(e.unitsAfter)}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-medium">{fmtNzd(e.wacAfter)}</td>
                  </>
                );
              })()}
              <td className="px-3 py-2 border-l border-zinc-800/70">
                <span className={`rounded px-1.5 py-0.5 text-xs ${sourceBadge[r.nzdValueSource]}`}>
                  {r.nzdValueSource}
                </span>
              </td>
              <td className="px-3 py-2 text-zinc-400">{r.source}</td>
              <td className="px-3 py-2 whitespace-nowrap text-right">
                <Link href={`/transactions/${r.id}/edit`} className="text-blue-400 hover:underline">edit</Link>
                <form
                  action={async () => {
                    "use server";
                    await deleteTransaction(r.id);
                  }}
                  className="inline ml-2"
                >
                  <ConfirmButton
                    message={`Delete this ${r.type} of ${r.units} ${r.coin}? The whole ledger recalculates.`}
                    className="text-red-400 hover:underline"
                  >
                    delete
                  </ConfirmButton>
                </form>
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={14} className="px-4 py-6 text-center text-zinc-400">
                No transactions match.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      </div>
      </div>
    </div>
  );
}

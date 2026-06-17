import Link from "next/link";
import { getLedger, loadAllTransactionsOrdered } from "@/lib/ledger";
import { fmtNzd, fmtUnits } from "@/lib/format";
import WarningBanner from "@/components/WarningBanner";

export const dynamic = "force-dynamic";

// Root page shares the layout's segment, so the title template isn't applied
// here — set the full title explicitly to match the other pages' format.
export const metadata = { title: { absolute: "Holdings - Crypto Tax NZ" } };

export default function Dashboard() {
  const txCount = loadAllTransactionsOrdered().length;
  const ledger = getLedger();
  const holdings = [...ledger.holdings.values()]
    .filter((h) => Math.abs(h.units) > 1e-12)
    .sort((a, b) => b.totalCost - a.totalCost);
  const totalCost = holdings.reduce((s, h) => s + h.totalCost, 0);

  return (
    <div>
      <h1 className="text-2xl font-semibold mb-6">Current Holdings</h1>
      <WarningBanner warnings={ledger.warnings} />

      {txCount === 0 ? (
        <div className="rounded-md border border-zinc-800 bg-zinc-900 p-8 text-center text-zinc-400">
          <p className="mb-4">No transactions yet.</p>
          <p>
            <Link href="/import" className="text-blue-400 underline">
              Import a CSV
            </Link>{" "}
            from EasyCrypto or Kraken, or{" "}
            <Link href="/transactions/new" className="text-blue-400 underline">
              add a transaction manually
            </Link>
            .
          </p>
        </div>
      ) : (
        <>
          <table className="w-full bg-zinc-900 rounded-md border border-zinc-800 text-sm">
            <thead>
              <tr className="text-left text-zinc-400 border-b border-zinc-800">
                <th className="px-4 py-2 font-medium">Coin</th>
                <th className="px-4 py-2 font-medium text-right">Units</th>
                <th className="px-4 py-2 font-medium text-right">Avg cost (WAC)</th>
                <th className="px-4 py-2 font-medium text-right">Cost basis</th>
              </tr>
            </thead>
            <tbody>
              {holdings.map((h) => (
                <tr key={h.coin} className="border-b border-zinc-800/70 last:border-0">
                  <td className="px-4 py-2 font-medium">{h.coin}</td>
                  <td className={`px-4 py-2 text-right tabular-nums ${h.units < 0 ? "text-red-400" : ""}`}>
                    {fmtUnits(h.units)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{fmtNzd(h.wac)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{fmtNzd(h.totalCost)}</td>
                </tr>
              ))}
              {holdings.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-zinc-400">
                    All positions closed.
                  </td>
                </tr>
              )}
            </tbody>
            {holdings.length > 0 && (
              <tfoot>
                <tr className="border-t border-zinc-800 font-medium">
                  <td className="px-4 py-2" colSpan={3}>
                    Total cost basis
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{fmtNzd(totalCost)}</td>
                </tr>
              </tfoot>
            )}
          </table>
          <p className="mt-4 text-sm text-zinc-400">
            {txCount} transaction{txCount === 1 ? "" : "s"} ·{" "}
            <Link href="/report" className="text-blue-400 underline">
              View tax report
            </Link>
          </p>
        </>
      )}
    </div>
  );
}

import Link from "next/link";
import { hasBinanceCredentials } from "@/lib/binance/api";
import { getBinanceSyncProgress } from "@/lib/binance/sync";
import BinanceSyncForm from "@/components/BinanceSyncForm";
import { formatNzDateTime } from "@/lib/taxYear";

export const dynamic = "force-dynamic";

export const metadata = { title: "Binance Sync" };

export default function BinanceSyncPage() {
  const hasCreds = hasBinanceCredentials();
  const progress = getBinanceSyncProgress();

  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-semibold mb-2">Binance API Sync</h1>
      <p className="mb-6 text-sm text-zinc-400">
        Pulls your spot trade fills directly from Binance. The API only exposes history per trading
        pair, so the sync scans every pair on the exchange (plus delisted NZD pairs) — a full scan
        takes 10–15 minutes within Binance&apos;s rate limits. Re-running is safe: already-imported
        trades are skipped, so use it for incremental updates too.
      </p>

      {!hasCreds ? (
        <div className="rounded-md border border-amber-700 bg-amber-950 px-4 py-3 text-sm text-amber-200">
          <p className="font-medium mb-1">No API credentials configured.</p>
          <p>
            Create a <strong>read-only</strong> API key (Binance → Account → API Management, leave
            trading/withdrawals disabled) and add to <code>.env.local</code>:
          </p>
          <pre className="mt-2 rounded bg-zinc-900 p-2 text-xs text-zinc-300">{`BINANCE_API_KEY=...\nBINANCE_API_SECRET=...`}</pre>
          <p className="mt-2">Then restart the dev server.</p>
        </div>
      ) : (
        <>
          {progress && (
            <div
              className={`mb-6 rounded-md border px-4 py-3 text-sm ${
                progress.phase === "scanning"
                  ? "border-blue-800 bg-blue-950 text-blue-200"
                  : progress.phase === "done"
                    ? "border-emerald-800 bg-emerald-950 text-emerald-200"
                    : "border-red-800 bg-red-950 text-red-300"
              }`}
            >
              <p className="font-medium">
                {progress.phase === "scanning" && (
                  <>Scanning… {progress.scanned}/{progress.totalSymbols || "?"} pairs · {progress.tradesFound} trades found (refresh for progress)</>
                )}
                {progress.phase === "done" && (
                  <>
                    Sync complete: {progress.inserted} imported, {progress.duplicates} duplicates skipped,{" "}
                    {progress.tradesFound} fills found since the start date.
                  </>
                )}
                {progress.phase === "error" && <>Sync failed.</>}
              </p>
              <p className="mt-1 text-xs opacity-80">
                Started {formatNzDateTime(progress.startedAt)}
                {progress.finishedAt ? ` · finished ${formatNzDateTime(progress.finishedAt)}` : ""}
              </p>
              {progress.errors.length > 0 && (
                <ul className="mt-2 list-disc pl-5">
                  {progress.errors.slice(0, 10).map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              )}
              {progress.phase === "done" && progress.inserted > 0 && (
                <p className="mt-2">
                  Missing NZD prices are being fetched in the background —{" "}
                  <Link href="/prices" className="underline">Prices page</Link>.
                </p>
              )}
            </div>
          )}
          {(!progress || progress.phase !== "scanning") && <BinanceSyncForm />}
        </>
      )}

      <p className="mt-6 text-xs text-zinc-500">
        Covers spot trades only. Binance Convert, staking rewards, and fiat deposits aren&apos;t
        included — add those manually if relevant.
      </p>
    </div>
  );
}

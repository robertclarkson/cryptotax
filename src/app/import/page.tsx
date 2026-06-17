import Link from "next/link";
import ImportFlow from "@/components/ImportFlow";

export const metadata = { title: "Import" };

export default function ImportPage() {
  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Import CSV</h1>
        <div className="flex gap-4">
          <Link href="/import/binance" className="text-sm text-blue-400 underline">
            Binance API sync
          </Link>
          <Link href="/import/batches" className="text-sm text-blue-400 underline">
            Import history
          </Link>
        </div>
      </div>
      <p className="mb-6 max-w-lg text-sm text-zinc-400">
        Upload an order export from EasyCrypto or a <strong>trades.csv</strong> export from Kraken
        (Documents → Export → Trades). Rows already imported are detected and skipped, so re-importing
        a full export is safe.
      </p>
      <ImportFlow />
    </div>
  );
}

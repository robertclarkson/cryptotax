"use client";

import Link from "next/link";
import { useActionState } from "react";
import { confirmImport, parseUpload, type ImportState } from "@/app/import/actions";
import { fmtNzd, fmtUnits } from "@/lib/format";

const initialState: ImportState = { step: "upload" };

export default function ImportFlow() {
  const [state, uploadAction, uploading] = useActionState(parseUpload, initialState);
  const [confirmState, confirmAction, confirming] = useActionState(confirmImport, state);

  // Once confirm has produced a result, show it; otherwise follow the upload state.
  const view = confirmState.step === "done" ? confirmState : state;

  if (view.step === "done" && view.summary) {
    const s = view.summary;
    return (
      <div className="rounded-md border border-emerald-800 bg-emerald-950 p-6 text-sm text-emerald-200 space-y-2">
        <p className="font-medium text-base">Import complete — {view.filename}</p>
        <p>
          {s.inserted} transaction{s.inserted === 1 ? "" : "s"} imported, {s.skipped} duplicate
          {s.skipped === 1 ? "" : "s"} skipped.
        </p>
        {s.resolved > 0 && <p>{s.resolved} NZD values filled from the local price cache.</p>}
        {s.stillPending > 0 && (
          <p className="text-amber-300">
            {s.stillPending} transaction{s.stillPending === 1 ? "" : "s"} need historical prices —
            fetching has started in the background. Track progress on the <Link href="/prices" className="underline">Prices page</Link>.
          </p>
        )}
        {s.priceErrors.length > 0 && (
          <ul className="list-disc pl-5 text-amber-300">
            {s.priceErrors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        )}
        <p className="pt-2">
          <Link href="/transactions" className="underline">View transactions</Link> ·{" "}
          <Link href="/import" className="underline">Import another file</Link>
        </p>
      </div>
    );
  }

  if (view.step === "preview" && view.legs) {
    const newCount = view.legs.filter((l) => l.status === "new").length;
    const dupCount = view.legs.length - newCount;
    return (
      <div>
        <div className="mb-4 rounded-md border border-zinc-800 bg-zinc-900 px-4 py-3 text-sm">
          <p>
            <strong>{view.filename}</strong> ({view.source}): {view.legs.length} transaction legs —{" "}
            <span className="text-emerald-400 font-medium">{newCount} new</span>,{" "}
            <span className="text-zinc-400">{dupCount} already imported</span>.
          </p>
          {view.rowErrors && view.rowErrors.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-amber-300">
              {view.rowErrors.map((e, i) => (
                <li key={i}>
                  Line {e.line}: {e.message}
                </li>
              ))}
            </ul>
          )}
          {view.skipped && view.skipped.length > 0 && (
            <details className="mt-2 text-zinc-400">
              <summary className="cursor-pointer">
                {view.skipped.length} row{view.skipped.length === 1 ? "" : "s"} intentionally skipped
                (transfers between your own wallets, fiat-only rows)
              </summary>
              <ul className="mt-1 list-disc pl-5">
                {view.skipped.map((e, i) => (
                  <li key={i}>
                    Line {e.line}: {e.message}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>

        <div className="max-h-96 overflow-y-auto rounded-md border border-zinc-800 mb-4">
          <table className="w-full bg-zinc-900 text-sm">
            <thead className="sticky top-0 bg-zinc-900 shadow-sm">
              <tr className="text-left text-zinc-400">
                <th className="px-3 py-2 font-medium">Date (UTC)</th>
                <th className="px-3 py-2 font-medium">Type</th>
                <th className="px-3 py-2 font-medium">Coin</th>
                <th className="px-3 py-2 font-medium text-right">Units</th>
                <th className="px-3 py-2 font-medium text-right">NZD value</th>
                <th className="px-3 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {view.legs.map((l) => (
                <tr key={l.sourceRowId} className={`border-t border-zinc-800/70 ${l.status === "duplicate" ? "opacity-50" : ""}`}>
                  <td className="px-3 py-1.5 whitespace-nowrap">{new Date(l.timestamp).toISOString().replace("T", " ").slice(0, 16)}</td>
                  <td className={`px-3 py-1.5 ${l.type === "buy" ? "text-emerald-400" : "text-red-400"}`}>{l.type}</td>
                  <td className="px-3 py-1.5 font-medium">{l.coin}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{fmtUnits(l.units)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">
                    {l.nzdValue != null ? fmtNzd(l.nzdValue) : <span className="text-amber-400">will fetch</span>}
                  </td>
                  <td className="px-3 py-1.5">{l.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex gap-3">
          <form action={confirmAction}>
            <input type="hidden" name="source" value={view.source} />
            <input type="hidden" name="filename" value={view.filename} />
            <input type="hidden" name="content" value={view.content} />
            <button
              disabled={confirming || newCount === 0}
              className="rounded-md bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-white disabled:opacity-50"
            >
              {confirming
                ? "Importing & fetching prices…"
                : newCount === 0
                  ? "Nothing new to import"
                  : `Import ${newCount} transaction${newCount === 1 ? "" : "s"}`}
            </button>
          </form>
          <Link href="/import" className="self-center text-sm text-zinc-400 underline">
            Cancel
          </Link>
        </div>
        {confirming && (
          <p className="mt-2 text-xs text-zinc-400">
            Historical prices are fetched at a polite rate from free APIs — large imports can take a few minutes.
          </p>
        )}
      </div>
    );
  }

  return (
    <form action={uploadAction} className="max-w-lg space-y-4">
      {view.error && (
        <div className="rounded-md border border-red-800 bg-red-950 px-4 py-2 text-sm text-red-300">
          {view.error}
        </div>
      )}
      <div>
        <label className="block text-sm font-medium text-zinc-300 mb-1" htmlFor="file">
          CSV export
        </label>
        <input
          id="file"
          name="file"
          type="file"
          accept=".csv,text/csv"
          required
          className="block w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm file:mr-3 file:rounded file:border-0 file:bg-zinc-100 file:px-3 file:py-1 file:text-zinc-900"
        />
      </div>
      <div>
        <label className="block text-sm font-medium text-zinc-300 mb-1" htmlFor="source">
          Exchange
        </label>
        <select id="source" name="source" className="rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm">
          <option value="">Auto-detect</option>
          <option value="easycrypto">EasyCrypto (order history)</option>
          <option value="kraken">Kraken (trades.csv)</option>
          <option value="stacked">Stacked (transactions)</option>
          <option value="xapo">XAPO (BTC account statement)</option>
          <option value="wirex">Wirex (annual statement)</option>
          <option value="coincorner">CoinCorner (transactions export)</option>
        </select>
      </div>
      <button
        disabled={uploading}
        className="rounded-md bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-white disabled:opacity-50"
      >
        {uploading ? "Parsing…" : "Upload & preview"}
      </button>
    </form>
  );
}

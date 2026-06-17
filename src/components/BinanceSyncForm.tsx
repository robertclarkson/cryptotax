"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { syncBinance, type BinanceSyncState } from "@/app/import/binance/actions";

export default function BinanceSyncForm() {
  const [state, formAction, pending] = useActionState(syncBinance, {} as BinanceSyncState);
  const router = useRouter();

  // Once the sync has been kicked off, poll the page so progress updates appear.
  useEffect(() => {
    if (!state.progress) return;
    const t = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(t);
  }, [state.progress, router]);

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-3">
      {state.error && (
        <div className="w-full rounded-md border border-red-800 bg-red-950 px-4 py-2 text-sm text-red-300">
          {state.error}
        </div>
      )}
      <div>
        <label className="block text-sm font-medium text-zinc-300 mb-1" htmlFor="since">
          Import trades since
        </label>
        <input
          id="since"
          name="since"
          type="date"
          defaultValue="2021-04-01"
          required
          className="rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>
      <div>
        <label className="block text-sm font-medium text-zinc-300 mb-1" htmlFor="assets">
          Limit to assets <span className="text-zinc-500">(blank = scan all pairs, slow)</span>
        </label>
        <input
          id="assets"
          name="assets"
          placeholder="BTC, USD, ETH, BNB"
          defaultValue="BTC, USD, ETH, BNB"
          className="w-56 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>
      <button
        disabled={pending}
        className="rounded-md bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-white disabled:opacity-50"
      >
        {pending ? "Starting…" : "Start sync"}
      </button>
    </form>
  );
}

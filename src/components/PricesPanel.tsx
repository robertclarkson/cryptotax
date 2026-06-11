"use client";

import { useActionState, useState } from "react";
import {
  fetchMissingPrices,
  setCoinMapping,
  setManualPrice,
  type PricesState,
} from "@/app/prices/actions";

const inputCls =
  "rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500";
const btnCls =
  "rounded-md bg-zinc-100 px-3 py-1.5 text-sm font-medium text-zinc-900 hover:bg-white disabled:opacity-50";

function Status({ state }: { state: PricesState }) {
  if (!state.message && !state.error) return null;
  return (
    <div className="mt-2 text-sm">
      {state.message && <p className="text-emerald-400">{state.message}</p>}
      {state.error && <p className="text-amber-300">{state.error}</p>}
    </div>
  );
}

export function FetchButton() {
  const [state, action, pending] = useActionState(() => fetchMissingPrices(), {} as PricesState);
  return (
    <form action={action}>
      <button disabled={pending} className={btnCls}>
        {pending ? "Fetching…" : "Fetch missing prices"}
      </button>
      <Status state={state} />
    </form>
  );
}

export function ManualPriceForm({
  coinGeckoId,
  date,
  coin,
}: {
  coinGeckoId: string;
  date: string;
  coin: string;
}) {
  const [state, action, pending] = useActionState(setManualPrice, {} as PricesState);
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="coinGeckoId" value={coinGeckoId} />
      <input type="hidden" name="date" value={date} />
      <input
        name="nzdPrice"
        type="number"
        step="any"
        min="0"
        placeholder={`NZD per ${coin}`}
        className={inputCls + " w-36"}
        required
      />
      <button disabled={pending} className={btnCls}>
        {pending ? "Saving…" : "Set"}
      </button>
      <Status state={state} />
    </form>
  );
}

export function CoinMappingForm({ initialTicker }: { initialTicker?: string }) {
  const [state, action, pending] = useActionState(setCoinMapping, {} as PricesState);
  const [ticker, setTicker] = useState(initialTicker ?? "");
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input
        name="ticker"
        placeholder="Ticker e.g. PEPE"
        value={ticker}
        onChange={(e) => setTicker(e.target.value)}
        className={inputCls + " w-32 uppercase"}
        required
      />
      <input
        name="coinGeckoId"
        placeholder="CoinGecko id e.g. pepe"
        className={inputCls + " w-56"}
        required
      />
      <button disabled={pending} className={btnCls}>
        {pending ? "Saving…" : "Save mapping"}
      </button>
      <Status state={state} />
    </form>
  );
}

"use client";

import { useActionState } from "react";
import { createOpeningPosition, type TxFormState } from "@/app/transactions/actions";

const inputCls =
  "w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500";
const labelCls = "block text-sm font-medium text-zinc-300 mb-1";

export interface OpeningFormValues {
  date: string; // YYYY-MM-DD (NZ)
  coin: string;
  units: string;
  costBasis: string;
}

export default function OpeningPositionForm({
  action = createOpeningPosition,
  initial,
  submitLabel = "Add starting position",
}: {
  action?: (prev: TxFormState, formData: FormData) => Promise<TxFormState>;
  initial?: Partial<OpeningFormValues>;
  submitLabel?: string;
}) {
  const [state, formAction, pending] = useActionState(action, {} as TxFormState);

  return (
    <form action={formAction} className="max-w-lg space-y-4">
      {state.error && (
        <div className="rounded-md border border-red-800 bg-red-950 px-4 py-2 text-sm text-red-300">
          {state.error}
        </div>
      )}

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className={labelCls} htmlFor="date">
            As at date (NZ)
          </label>
          <input
            id="date"
            name="date"
            type="date"
            required
            defaultValue={initial?.date}
            className={inputCls}
          />
          <p className="mt-1 text-xs text-zinc-400">
            Entered at midnight NZ time, before any trades that day.
          </p>
        </div>
        <div>
          <label className={labelCls} htmlFor="coin">
            Coin (ticker)
          </label>
          <input
            id="coin"
            name="coin"
            required
            placeholder="BTC"
            defaultValue={initial?.coin}
            className={inputCls + " uppercase"}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className={labelCls} htmlFor="units">
            Units held
          </label>
          <input
            id="units"
            name="units"
            type="number"
            step="any"
            min="0"
            required
            defaultValue={initial?.units}
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="costBasis">
            Total cost basis (NZD)
          </label>
          <input
            id="costBasis"
            name="costBasis"
            type="number"
            step="any"
            min="0"
            placeholder="blank = market value at that date"
            defaultValue={initial?.costBasis}
            className={inputCls}
          />
        </div>
      </div>

      <div className="rounded-md border border-zinc-700 bg-zinc-800/40 p-4 text-xs text-zinc-400 space-y-1">
        <p>
          <strong className="text-zinc-300">Use what you actually paid if you know it</strong> — total NZD
          spent acquiring these units (your records, old statements, bank history).
        </p>
        <p>
          If unknown, leave it blank and the market value at the as-at date is used. A higher cost basis
          means lower taxed gains later, so the market-value approximation matters — check it&apos;s
          reasonable for your situation.
        </p>
      </div>

      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-white disabled:opacity-50"
      >
        {pending ? "Saving…" : submitLabel}
      </button>
    </form>
  );
}

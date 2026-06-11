"use client";

import { useActionState, useState } from "react";
import type { TxFormState } from "@/app/transactions/actions";

export interface TxFormValues {
  datetime: string; // NZ-local datetime-local value
  type: "buy" | "sell";
  coin: string;
  units: string;
  nzdValue: string;
  feeNzd: string;
  notes: string;
}

const inputCls =
  "w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500";
const labelCls = "block text-sm font-medium text-zinc-300 mb-1";

export default function TxForm({
  action,
  initial,
  allowC2c = false,
  submitLabel,
}: {
  action: (prev: TxFormState, formData: FormData) => Promise<TxFormState>;
  initial?: Partial<TxFormValues>;
  allowC2c?: boolean;
  submitLabel: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const [c2c, setC2c] = useState(false);
  const [type, setType] = useState<"buy" | "sell">(initial?.type ?? "buy");

  return (
    <form action={formAction} className="max-w-lg space-y-4">
      {state.error && (
        <div className="rounded-md border border-red-800 bg-red-950 px-4 py-2 text-sm text-red-300">
          {state.error}
        </div>
      )}

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className={labelCls} htmlFor="datetime">
            Date &amp; time (NZ)
          </label>
          <input
            id="datetime"
            name="datetime"
            type="datetime-local"
            required
            defaultValue={initial?.datetime}
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="type">
            Type
          </label>
          <select
            id="type"
            name="type"
            value={type}
            onChange={(e) => setType(e.target.value as "buy" | "sell")}
            className={inputCls}
          >
            <option value="buy">Buy</option>
            <option value="sell">Sell</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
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
        <div>
          <label className={labelCls} htmlFor="units">
            Units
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
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className={labelCls} htmlFor="nzdValue">
            NZD value (excl. fee)
          </label>
          <input
            id="nzdValue"
            name="nzdValue"
            type="number"
            step="any"
            min="0"
            placeholder="blank = fetch market price"
            defaultValue={initial?.nzdValue}
            className={inputCls}
          />
          <p className="mt-1 text-xs text-zinc-400">
            Leave blank to fetch the historical market price automatically.
          </p>
        </div>
        <div>
          <label className={labelCls} htmlFor="feeNzd">
            Fee (NZD)
          </label>
          <input
            id="feeNzd"
            name="feeNzd"
            type="number"
            step="any"
            min="0"
            defaultValue={initial?.feeNzd}
            className={inputCls}
          />
        </div>
      </div>

      {allowC2c && (
        <div className="rounded-md border border-zinc-700 bg-zinc-800/40 p-4">
          <label className="flex items-center gap-2 text-sm font-medium text-zinc-300">
            <input
              type="checkbox"
              name="c2c"
              checked={c2c}
              onChange={(e) => setC2c(e.target.checked)}
            />
            Crypto-to-crypto trade (the other side is another coin, not NZD)
          </label>
          {c2c && (
            <div className="mt-3 grid grid-cols-2 gap-4">
              <div>
                <label className={labelCls} htmlFor="c2cCoin">
                  {type === "buy" ? "Coin sold" : "Coin received"}
                </label>
                <input id="c2cCoin" name="c2cCoin" placeholder="ETH" className={inputCls + " uppercase"} />
              </div>
              <div>
                <label className={labelCls} htmlFor="c2cUnits">
                  Units
                </label>
                <input id="c2cUnits" name="c2cUnits" type="number" step="any" min="0" className={inputCls} />
              </div>
              <p className="col-span-2 text-xs text-zinc-400">
                Both legs share the same NZD value. If left blank it is fetched from the market price of
                the {type === "buy" ? "bought" : "sold"} coin above.
              </p>
            </div>
          )}
        </div>
      )}

      <div>
        <label className={labelCls} htmlFor="notes">
          Notes
        </label>
        <input id="notes" name="notes" defaultValue={initial?.notes} className={inputCls} />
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

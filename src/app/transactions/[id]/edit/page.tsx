import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { transactions } from "@/db/schema";
import TxForm from "@/components/TxForm";
import OpeningPositionForm from "@/components/OpeningPositionForm";
import { updateOpeningPosition, updateTransaction } from "../../actions";
import { utcToNzLocal } from "@/lib/taxYear";

export const metadata = { title: "Edit Transaction" };

export default async function EditTransactionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const tx = db.select().from(transactions).where(eq(transactions.id, Number(id))).get();
  if (!tx) notFound();

  if (tx.kind === "opening") {
    const update = updateOpeningPosition.bind(null, tx.id);
    return (
      <div>
        <h1 className="text-2xl font-semibold mb-2">Edit Starting Position</h1>
        <p className="mb-6 text-sm text-zinc-400">
          Holdings you had before your imported trade history begins. Adjust the units to match what you
          actually held, or the cost basis to match what you paid — the whole ledger recalculates.
        </p>
        <OpeningPositionForm
          action={update}
          submitLabel="Save changes"
          initial={{
            // utcToNzLocal returns YYYY-MM-DDTHH:mm; the date input wants just the date
            date: utcToNzLocal(tx.timestamp).slice(0, 10),
            coin: tx.coin,
            units: String(tx.units),
            costBasis: tx.nzdValue == null ? "" : String(tx.nzdValue),
          }}
        />
      </div>
    );
  }

  const update = updateTransaction.bind(null, tx.id);

  return (
    <div>
      <h1 className="text-2xl font-semibold mb-2">Edit Transaction</h1>
      <p className="mb-6 text-sm text-zinc-400">
        Source: {tx.source}
        {tx.counterpartId != null && " · part of a crypto-to-crypto trade (edit each leg separately)"}
        {tx.nzdValueSource === "coingecko" &&
          " · NZD value was fetched from CoinGecko — changing it makes it a manual override"}
      </p>
      <TxForm
        action={update}
        submitLabel="Save changes"
        initial={{
          datetime: utcToNzLocal(tx.timestamp),
          type: tx.type,
          coin: tx.coin,
          units: String(tx.units),
          nzdValue: tx.nzdValue == null ? "" : String(tx.nzdValue),
          feeNzd: String(tx.feeNzd),
          notes: tx.notes ?? "",
        }}
      />
    </div>
  );
}

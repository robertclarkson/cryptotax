import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { transactions } from "@/db/schema";
import TxForm from "@/components/TxForm";
import { updateTransaction } from "../../actions";
import { utcToNzLocal } from "@/lib/taxYear";

export default async function EditTransactionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const tx = db.select().from(transactions).where(eq(transactions.id, Number(id))).get();
  if (!tx) notFound();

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

import Link from "next/link";
import TxForm from "@/components/TxForm";
import { createTransaction } from "../actions";

export const metadata = { title: "Add Transaction" };

export default function NewTransactionPage() {
  return (
    <div>
      <h1 className="text-2xl font-semibold mb-2">Add Transaction</h1>
      <p className="mb-6 text-sm text-zinc-400">
        Recording holdings from before your trade history?{" "}
        <Link href="/transactions/opening" className="text-blue-400 underline">
          Enter a starting position instead
        </Link>
        .
      </p>
      <TxForm action={createTransaction} allowC2c submitLabel="Add transaction" />
    </div>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { transactions } from "@/db/schema";
import { getLedger } from "@/lib/ledger";
import { fmtNzd, fmtNzdSigned, fmtUnits } from "@/lib/format";
import { formatNzDateTime, taxYearOf } from "@/lib/taxYear";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return { title: `Transaction #${id}` };
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between border-b border-zinc-800/70 px-4 py-2 last:border-0">
      <span className="text-zinc-400">{label}</span>
      <span className="tabular-nums">{children}</span>
    </div>
  );
}

export default async function TransactionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const tx = db.select().from(transactions).where(eq(transactions.id, Number(id))).get();
  if (!tx) notFound();

  const ledger = getLedger();
  const disposal = ledger.disposals.find((d) => d.txId === tx.id);
  const counterpart =
    tx.counterpartId != null
      ? db.select().from(transactions).where(eq(transactions.id, tx.counterpartId)).get()
      : null;

  return (
    <div className="max-w-xl">
      <h1 className="text-2xl font-semibold mb-6">
        {tx.type === "buy" ? "Buy" : "Sell"} {fmtUnits(tx.units)} {tx.coin}
      </h1>

      <div className="rounded-md border border-zinc-800 bg-zinc-900 text-sm mb-6">
        <Row label="Date (NZ)">{formatNzDateTime(tx.timestamp)}</Row>
        <Row label="Tax year">FY{taxYearOf(tx.timestamp)}</Row>
        <Row label="Units">{fmtUnits(tx.units)} {tx.coin}</Row>
        <Row label="NZD value (excl. fee)">
          {tx.nzdValue == null ? "pending — price not yet resolved" : fmtNzd(tx.nzdValue)}
        </Row>
        <Row label="Fee">{fmtNzd(tx.feeNzd)}</Row>
        <Row label="Value source">{tx.nzdValueSource}</Row>
        <Row label="Imported from">{tx.source}</Row>
        {tx.notes && <Row label="Notes">{tx.notes}</Row>}
        {counterpart && (
          <Row label="Other leg of trade">
            <Link href={`/transactions/${counterpart.id}`} className="text-blue-400 underline">
              {counterpart.type} {fmtUnits(counterpart.units)} {counterpart.coin}
            </Link>
          </Row>
        )}
      </div>

      {disposal && (
        <>
          <h2 className="text-lg font-semibold mb-3">Disposal calculation (weighted average cost)</h2>
          <div className="rounded-md border border-zinc-800 bg-zinc-900 text-sm mb-6">
            <Row label="Proceeds (value − fee)">{fmtNzd(disposal.proceeds)}</Row>
            <Row label="WAC at time of sale">{fmtNzd(disposal.wacAtSale)} / {tx.coin}</Row>
            <Row label={`Cost basis (${fmtUnits(disposal.units)} × WAC)`}>{fmtNzd(disposal.costBasis)}</Row>
            <Row label="Realized gain / loss">
              <span className={disposal.gain >= 0 ? "text-emerald-400 font-medium" : "text-red-400 font-medium"}>
                {fmtNzdSigned(disposal.gain)}
              </span>
            </Row>
          </div>
        </>
      )}

      {tx.type === "buy" && tx.nzdValue != null && (
        <p className="text-sm text-zinc-400 mb-6">
          This acquisition added {fmtNzd(tx.nzdValue + tx.feeNzd)} to the {tx.coin} cost pool
          (value + fee capitalized).
        </p>
      )}

      <div className="flex gap-4 text-sm">
        <Link href={`/transactions/${tx.id}/edit`} className="text-blue-400 underline">Edit</Link>
        <Link href="/transactions" className="text-zinc-400 underline">Back to transactions</Link>
      </div>
    </div>
  );
}

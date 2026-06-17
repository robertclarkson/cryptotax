import Link from "next/link";
import { desc } from "drizzle-orm";
import { db } from "@/db";
import { importBatches } from "@/db/schema";
import { formatNzDateTime } from "@/lib/taxYear";
import { deleteBatch } from "../actions";
import ConfirmButton from "@/components/ConfirmButton";

export const dynamic = "force-dynamic";

export const metadata = { title: "Import History" };

export default function BatchesPage() {
  const batches = db.select().from(importBatches).orderBy(desc(importBatches.importedAt)).all();

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Import History</h1>
        <Link href="/import" className="text-sm text-blue-400 underline">
          New import
        </Link>
      </div>

      <table className="w-full bg-zinc-900 rounded-md border border-zinc-800 text-sm">
        <thead>
          <tr className="text-left text-zinc-400 border-b border-zinc-800">
            <th className="px-4 py-2 font-medium">Imported (NZ)</th>
            <th className="px-4 py-2 font-medium">Source</th>
            <th className="px-4 py-2 font-medium">File</th>
            <th className="px-4 py-2 font-medium text-right">Rows</th>
            <th className="px-4 py-2 font-medium text-right">Skipped</th>
            <th className="px-4 py-2"></th>
          </tr>
        </thead>
        <tbody>
          {batches.map((b) => (
            <tr key={b.id} className="border-b border-zinc-800/70 last:border-0">
              <td className="px-4 py-2 whitespace-nowrap">{formatNzDateTime(b.importedAt)}</td>
              <td className="px-4 py-2">{b.source}</td>
              <td className="px-4 py-2">{b.filename}</td>
              <td className="px-4 py-2 text-right tabular-nums">{b.rowCount}</td>
              <td className="px-4 py-2 text-right tabular-nums">{b.skippedCount}</td>
              <td className="px-4 py-2 text-right">
                <form
                  action={async () => {
                    "use server";
                    await deleteBatch(b.id);
                  }}
                >
                  <ConfirmButton
                    message={`Undo this import? ${b.rowCount} transactions from ${b.filename} will be deleted.`}
                    className="text-red-400 hover:underline"
                  >
                    Undo (delete {b.rowCount} transactions)
                  </ConfirmButton>
                </form>
              </td>
            </tr>
          ))}
          {batches.length === 0 && (
            <tr>
              <td colSpan={6} className="px-4 py-6 text-center text-zinc-400">
                No imports yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

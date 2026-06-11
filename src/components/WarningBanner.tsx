import Link from "next/link";
import type { LedgerWarning } from "@/lib/types";
import { formatNzDate } from "@/lib/taxYear";
import { fmtUnits } from "@/lib/format";

export default function WarningBanner({ warnings }: { warnings: LedgerWarning[] }) {
  if (warnings.length === 0) return null;

  const unresolved = warnings.filter((w) => w.kind === "unresolved-price");
  const oversells = warnings.filter((w) => w.kind === "oversell");

  return (
    <div className="mb-6 rounded-md border border-amber-700 bg-amber-950 px-4 py-3 text-sm text-amber-200">
      {unresolved.length > 0 && (
        <p>
          <strong>{unresolved.length}</strong> transaction{unresolved.length === 1 ? " has" : "s have"} an
          unresolved NZD value and {unresolved.length === 1 ? "is" : "are"} excluded from all figures —
          results are incomplete.{" "}
          <Link href="/prices" className="underline font-medium">
            Resolve prices
          </Link>
        </p>
      )}
      {oversells.map((w) => (
        <p key={w.txId} className="mt-1">
          Oversell: sold {fmtUnits(w.unitsSold)} {w.coin} on {formatNzDate(w.timestamp)} but only{" "}
          {fmtUnits(w.unitsHeld)} held —{" "}
          <Link href={`/transactions/${w.txId}`} className="underline font-medium">
            view transaction
          </Link>
          . A prior acquisition is probably missing —{" "}
          <Link href="/transactions/opening" className="underline font-medium">
            enter a starting position
          </Link>
          .
        </p>
      ))}
    </div>
  );
}

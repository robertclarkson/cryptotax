import { redirect } from "next/navigation";
import { loadAllTransactionsOrdered } from "@/lib/ledger";
import { taxYearOf } from "@/lib/taxYear";

export const dynamic = "force-dynamic";

export default function ReportIndex() {
  const rows = loadAllTransactionsOrdered();
  if (rows.length === 0) redirect("/");
  const latest = Math.max(...rows.map((r) => taxYearOf(r.timestamp)));
  redirect(`/report/${latest}`);
}

import { buildYearCsv } from "@/lib/reportCsv";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ year: string }> }) {
  const { year } = await params;
  const y = Number(year);
  if (!Number.isInteger(y) || y < 2009 || y > 2100) {
    return new Response("Invalid tax year", { status: 400 });
  }
  const csv = buildYearCsv(y);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="crypto-tax-FY${y}-working-paper.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

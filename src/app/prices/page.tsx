import Link from "next/link";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { coinMap, transactions } from "@/db/schema";
import { fmtUnits } from "@/lib/format";
import { utcDateOf } from "@/lib/taxYear";
import { CoinMappingForm, FetchButton, ManualPriceForm } from "@/components/PricesPanel";
import { isPriceResolveRunning } from "@/lib/prices/resolve";

export const dynamic = "force-dynamic";

export const metadata = { title: "Prices" };

export default function PricesPage() {
  const resolving = isPriceResolveRunning();
  const pending = db
    .select()
    .from(transactions)
    .where(and(eq(transactions.nzdValueSource, "pending"), isNull(transactions.nzdValue)))
    .orderBy(asc(transactions.timestamp))
    .all();

  const mappings = new Map(db.select().from(coinMap).all().map((m) => [m.ticker, m.coinGeckoId]));

  // Group driving legs by (coin, UTC date); counterpart legs resolve automatically.
  const groups = new Map<string, { coin: string; date: string; coinGeckoId: string | null; txs: typeof pending }>();
  let counterpartOnly = 0;
  for (const tx of pending) {
    if (tx.rawCurrency === "COUNTERPART") {
      counterpartOnly++;
      continue;
    }
    const date = utcDateOf(tx.timestamp);
    const key = `${tx.coin}|${date}`;
    const g = groups.get(key) ?? { coin: tx.coin, date, coinGeckoId: mappings.get(tx.coin) ?? null, txs: [] };
    g.txs.push(tx);
    groups.set(key, g);
  }
  const unmappedTickers = [...new Set([...groups.values()].filter((g) => !g.coinGeckoId).map((g) => g.coin))];

  return (
    <div>
      <h1 className="text-2xl font-semibold mb-6">Prices</h1>

      {resolving && (
        <div className="mb-6 rounded-md border border-blue-800 bg-blue-950 px-4 py-3 text-sm text-blue-200">
          A price fetch is running in the background. Refresh this page to see progress.
        </div>
      )}

      <section className="mb-10">
        <h2 className="text-lg font-semibold mb-3">Unresolved NZD values</h2>
        {groups.size === 0 ? (
          <p className="text-sm text-zinc-400">
            All transactions have NZD values{counterpartOnly > 0 ? ` (${counterpartOnly} linked legs will fill in on next fetch)` : ""}. 🎉
          </p>
        ) : (
          <>
            <div className="mb-4">
              <FetchButton />
            </div>
            <div className="space-y-3">
              {[...groups.values()].map((g) => (
                <div key={`${g.coin}|${g.date}`} className="rounded-md border border-amber-800 bg-amber-950 p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <span className="font-medium">{g.coin}</span> on {g.date} (UTC) —{" "}
                      {g.txs.length} transaction{g.txs.length === 1 ? "" : "s"}:{" "}
                      {g.txs
                        .slice(0, 4)
                        .map((t) => `${t.type} ${fmtUnits(t.units)}`)
                        .join(", ")}
                      {g.txs.length > 4 && "…"}
                      {!g.coinGeckoId && (
                        <span className="ml-2 text-amber-300 font-medium">— no CoinGecko mapping for {g.coin}</span>
                      )}
                    </div>
                    {g.coinGeckoId && (
                      <ManualPriceForm coinGeckoId={g.coinGeckoId} date={g.date} coin={g.coin} />
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      <section className="mb-10">
        <h2 className="text-lg font-semibold mb-1">Ticker → CoinGecko mappings</h2>
        <p className="mb-3 text-sm text-zinc-400">
          Unknown tickers are never guessed. Find the id in the coin&apos;s coingecko.com URL, e.g.{" "}
          <code className="rounded bg-zinc-800 px-1">coingecko.com/en/coins/<strong>bitcoin</strong></code>.
        </p>
        <CoinMappingForm initialTicker={unmappedTickers[0]} />
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-zinc-400">
            {mappings.size} mappings configured
          </summary>
          <div className="mt-2 columns-3 gap-8 max-w-xl">
            {[...mappings.entries()].sort().map(([t, id]) => (
              <p key={t} className="text-zinc-400">
                {t} → {id}
              </p>
            ))}
          </div>
        </details>
      </section>

      <p className="text-sm text-zinc-400">
        Prices come from free daily-history APIs (Binance × ECB rates by default; CoinGecko when an API
        key is configured) and are cached locally — each coin/date is fetched once. You can override any individual transaction&apos;s NZD value on its{" "}
        <Link href="/transactions" className="underline">edit page</Link>.
      </p>
    </div>
  );
}

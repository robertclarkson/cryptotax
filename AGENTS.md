<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Crypto Tax NZ

NZ crypto tax calculator: Next.js 16 (App Router) + better-sqlite3/Drizzle. Single user, local only — no auth, no deployment.

## Commands
- `npm run dev` / `npm run build` / `npm test` (vitest)
- DB at `data/cryptotax.db`; schema auto-migrates on boot in `src/db/index.ts` (CREATE TABLE IF NOT EXISTS — no drizzle-kit step). Schema changes: edit both `src/db/schema.ts` and the SQL in `src/db/index.ts`, then delete the db file (rebuilt by re-importing CSVs).

## Architecture invariants
- `src/lib/wac.ts` is a pure function — no DB, no I/O. All tax numbers flow from `computeLedger`; covered by hand-computed fixtures in `tests/wac.test.ts`. Never put DB access in it.
- Nothing computed is stored. Every page recomputes the ledger from all transactions on render (`getLedger`). Edits/imports/undo need no invalidation.
- Money semantics: `nzdValue` excludes fees. Buy: cost basis = nzdValue + feeNzd. Sell: proceeds = nzdValue − feeNzd. `nzdValue = null` means unresolved — excluded from the ledger with a warning.
- Crypto-to-crypto trades are two rows linked by `counterpartId`, sharing one NZD value. Driving leg: `rawCurrency = null` (valued units × market price); other leg: `rawCurrency = 'COUNTERPART'` (copies). USD-priced rows: `rawCurrency = 'USD'`, converted via the implied USD→NZD rate from the same coin's cached usd/nzd prices.
- Other fiat-priced rows (e.g. CoinCorner GBP): `rawCurrency`/`rawFeeCurrency` set to a fiat in `FX_FIATS` (`src/lib/prices/fx.ts`). Resolved as `rawValue × <fiat>→NZD` using historical ECB rates from frankfurter.dev, cached in `price_cache` under a synthetic `fx:<CCY>` id. Add new fiats to `FX_FIATS`.
- Dedup on `(source, sourceRowId)` unique index — importers must produce stable sourceRowIds.
- Timestamps are UTC epoch ms; tax years bucket at midnight 1 April Pacific/Auckland (`src/lib/taxYear.ts`); price-cache dates are UTC calendar days.
- Exchange CSV quirks (column names, asset codes, date timezones) live in each importer + `columnMaps.ts`. EasyCrypto/Stacked dates are NZ-local; Kraken/XAPO/Wirex/CoinCorner are UTC. Wirex files are UTF-16 + semicolons — decoded by `decodeCsv` before parsing. CoinCorner is GBP-denominated; only `Type=Trade` rows are crypto (deposits/withdrawals/balance-transfers are skipped fiat movements).
- Price fetching is throttled and single-flight (`resolvePendingPrices` joins an in-flight run via globalThis). Keyless path: Binance kline × frankfurter ECB FX; CoinGecko when `COINGECKO_API_KEY` is set. Import never blocks on fetching.
- `kind` column: `trade` | `spend` (card/ATM disposals) | `interest`/`cashback` (income — summed separately in the tax report).

## Real data
Real user exports live in `example-exports/` (real financial data — never commit, never copy into test fixtures). Synthetic format-identical fixtures are in `tests/fixtures/`.

import { sqliteTable, text, integer, real, uniqueIndex } from "drizzle-orm/sqlite-core";

export const importBatches = sqliteTable("import_batches", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  source: text("source").notNull(),
  filename: text("filename").notNull(),
  importedAt: integer("imported_at").notNull(),
  rowCount: integer("row_count").notNull().default(0),
  skippedCount: integer("skipped_count").notNull().default(0),
});

export const transactions = sqliteTable(
  "transactions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    timestamp: integer("timestamp").notNull(), // UTC epoch ms
    type: text("type", { enum: ["buy", "sell"] }).notNull(),
    coin: text("coin").notNull(), // normalized ticker, e.g. BTC
    units: real("units").notNull(), // always positive
    nzdValue: real("nzd_value"), // total NZD value excluding fee; null = unresolved
    nzdValueSource: text("nzd_value_source", {
      enum: ["csv", "coingecko", "manual", "pending"],
    })
      .notNull()
      .default("pending"),
    feeNzd: real("fee_nzd").notNull().default(0),
    // Original quote-currency amounts for deferred NZD resolution:
    // rawCurrency 'USD' → convert rawValue via implied USD→NZD rate;
    // 'COUNTERPART' → copy resolved value from the linked c2c leg;
    // null → value as units × NZD market price of the coin.
    rawValue: real("raw_value"),
    rawCurrency: text("raw_currency"),
    rawFeeValue: real("raw_fee_value"),
    rawFeeCurrency: text("raw_fee_currency"),
    source: text("source", {
      enum: ["easycrypto", "kraken", "stacked", "xapo", "wirex", "binance", "coincorner", "manual"],
    }).notNull(),
    // 'trade' = exchange buy/sell; 'spend' = card/ATM/fee disposal;
    // 'interest'/'cashback' = income — acquisition at market value, reported as taxable income;
    // 'opening' = starting position seeding the cost pool (pre-history holdings)
    kind: text("kind", { enum: ["trade", "spend", "interest", "cashback", "opening"] })
      .notNull()
      .default("trade"),
    sourceRowId: text("source_row_id").notNull(),
    importBatchId: integer("import_batch_id").references(() => importBatches.id, {
      onDelete: "cascade",
    }),
    counterpartId: integer("counterpart_id"),
    notes: text("notes"),
  },
  (t) => [uniqueIndex("tx_source_row_unique").on(t.source, t.sourceRowId)]
);

export const priceCache = sqliteTable(
  "price_cache",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    coinGeckoId: text("coingecko_id").notNull(),
    date: text("date").notNull(), // YYYY-MM-DD (UTC)
    usdPrice: real("usd_price"),
    nzdPrice: real("nzd_price"),
    manual: integer("manual").notNull().default(0),
    fetchedAt: integer("fetched_at").notNull(),
  },
  (t) => [uniqueIndex("price_coin_date_unique").on(t.coinGeckoId, t.date)]
);

export const coinMap = sqliteTable("coin_map", {
  ticker: text("ticker").primaryKey(),
  coinGeckoId: text("coingecko_id").notNull(),
});

export type TransactionRow = typeof transactions.$inferSelect;
export type NewTransactionRow = typeof transactions.$inferInsert;
export type ImportBatchRow = typeof importBatches.$inferSelect;
export type PriceCacheRow = typeof priceCache.$inferSelect;

import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "cryptotax.db");

const SEED_COIN_MAP: Record<string, string> = {
  BTC: "bitcoin",
  ETH: "ethereum",
  XRP: "ripple",
  ADA: "cardano",
  SOL: "solana",
  DOGE: "dogecoin",
  LTC: "litecoin",
  DOT: "polkadot",
  LINK: "chainlink",
  AVAX: "avalanche-2",
  MATIC: "matic-network",
  POL: "polygon-ecosystem-token",
  ATOM: "cosmos",
  XLM: "stellar",
  ALGO: "algorand",
  BCH: "bitcoin-cash",
  ETC: "ethereum-classic",
  USDT: "tether",
  USDC: "usd-coin",
  DAI: "dai",
  UNI: "uniswap",
  AAVE: "aave",
  TRX: "tron",
  NEAR: "near",
  FTM: "fantom",
  EOS: "eos",
  XTZ: "tezos",
  XMR: "monero",
  DASH: "dash",
  ZEC: "zcash",
  WXT: "wirex",
  BNB: "binancecoin",
  BUSD: "binance-usd",
};

function createDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const sqlite = new Database(DB_PATH);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  migrate(sqlite);
  return drizzle(sqlite, { schema });
}

function migrate(sqlite: Database.Database) {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS import_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source TEXT NOT NULL,
      filename TEXT NOT NULL,
      imported_at INTEGER NOT NULL,
      row_count INTEGER NOT NULL DEFAULT 0,
      skipped_count INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp INTEGER NOT NULL,
      type TEXT NOT NULL,
      coin TEXT NOT NULL,
      units REAL NOT NULL,
      nzd_value REAL,
      nzd_value_source TEXT NOT NULL DEFAULT 'pending',
      fee_nzd REAL NOT NULL DEFAULT 0,
      raw_value REAL,
      raw_currency TEXT,
      raw_fee_value REAL,
      raw_fee_currency TEXT,
      source TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'trade',
      source_row_id TEXT NOT NULL,
      import_batch_id INTEGER REFERENCES import_batches(id) ON DELETE CASCADE,
      counterpart_id INTEGER,
      notes TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS tx_source_row_unique ON transactions(source, source_row_id);
    CREATE INDEX IF NOT EXISTS tx_timestamp_idx ON transactions(timestamp);
    CREATE TABLE IF NOT EXISTS price_cache (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      coingecko_id TEXT NOT NULL,
      date TEXT NOT NULL,
      usd_price REAL,
      nzd_price REAL,
      manual INTEGER NOT NULL DEFAULT 0,
      fetched_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS price_coin_date_unique ON price_cache(coingecko_id, date);
    CREATE TABLE IF NOT EXISTS coin_map (
      ticker TEXT PRIMARY KEY,
      coingecko_id TEXT NOT NULL
    );
  `);
  const seed = sqlite.prepare(
    "INSERT OR IGNORE INTO coin_map (ticker, coingecko_id) VALUES (?, ?)"
  );
  for (const [ticker, id] of Object.entries(SEED_COIN_MAP)) seed.run(ticker, id);
}

// Singleton across Next.js dev hot reloads
const globalForDb = globalThis as unknown as { __cryptotaxDb?: ReturnType<typeof createDb> };
export const db = (globalForDb.__cryptotaxDb ??= createDb());

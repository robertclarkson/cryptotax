/**
 * All exchange-specific column names, asset codes, and header heuristics live
 * here — adjust this file (not the parsers) when a real CSV export differs.
 * Header candidates are matched case-insensitively after trimming.
 */

export const EASYCRYPTO_COLUMNS = {
  orderId: ["order id", "order #", "order number", "id", "reference"],
  date: ["date", "order date", "created", "completed", "date completed"],
  type: ["type", "order type", "direction", "buy/sell"],
  coin: ["coin", "currency", "asset", "coin/token", "symbol"],
  units: ["amount", "coin amount", "amount of coin", "quantity", "volume", "amount (coin)"],
  nzdValue: ["nzd", "nzd value", "total nzd", "value (nzd)", "total", "nzd amount", "value nzd", "total (nzd)"],
  feeNzd: ["fee", "fee (nzd)", "fee nzd", "fees"],
} as const;

export const KRAKEN_COLUMNS = {
  txid: ["txid"],
  pair: ["pair"],
  time: ["time"],
  type: ["type"],
  price: ["price"],
  cost: ["cost"],
  fee: ["fee"],
  vol: ["vol"],
} as const;

/** Kraken legacy asset codes → normalized tickers. */
export const KRAKEN_ASSET_MAP: Record<string, string> = {
  XXBT: "BTC",
  XBT: "BTC",
  XETH: "ETH",
  XETC: "ETC",
  XLTC: "LTC",
  XXRP: "XRP",
  XXLM: "XLM",
  XXMR: "XMR",
  XZEC: "ZEC",
  XXDG: "DOGE",
  XDG: "DOGE",
  XREP: "REP",
  XMLN: "MLN",
  ZUSD: "USD",
  ZEUR: "EUR",
  ZGBP: "GBP",
  ZCAD: "CAD",
  ZAUD: "AUD",
  ZJPY: "JPY",
  ZNZD: "NZD",
};

export const FIAT_TICKERS = new Set(["NZD", "USD", "EUR", "GBP", "CAD", "AUD", "JPY"]);

/**
 * Quote currencies Kraken uses, longest codes first so pair-splitting by
 * suffix is unambiguous (e.g. XXBTZUSD, ETHNZD, SOLUSD, ETHXBT).
 */
export const KRAKEN_QUOTE_CODES = [
  "ZUSD", "ZEUR", "ZGBP", "ZCAD", "ZAUD", "ZJPY", "ZNZD",
  "XXBT", "XETH",
  "USDT", "USDC", "USD", "EUR", "GBP", "CAD", "AUD", "JPY", "NZD",
  "XBT", "ETH", "DAI",
];

export function normalizeKrakenAsset(code: string): string {
  const upper = code.toUpperCase();
  return KRAKEN_ASSET_MAP[upper] ?? upper;
}

/** Split a Kraken pair string (e.g. "XXBTZUSD", "SOLNZD", "ETHXBT", "BTC/USD") into normalized [base, quote]. */
export function splitKrakenPair(pair: string): [string, string] | null {
  const cleaned = pair.trim().toUpperCase();
  if (cleaned.includes("/")) {
    const [b, q] = cleaned.split("/");
    if (b && q) return [normalizeKrakenAsset(b), normalizeKrakenAsset(q)];
    return null;
  }
  for (const quote of KRAKEN_QUOTE_CODES) {
    if (cleaned.length > quote.length && cleaned.endsWith(quote)) {
      return [normalizeKrakenAsset(cleaned.slice(0, -quote.length)), normalizeKrakenAsset(quote)];
    }
  }
  return null;
}

/** Find the actual header name for a field given candidate names. */
export function matchHeader(headers: string[], candidates: readonly string[]): string | null {
  const normalized = new Map(headers.map((h) => [h.trim().toLowerCase(), h]));
  for (const c of candidates) {
    const hit = normalized.get(c);
    if (hit !== undefined) return hit;
  }
  return null;
}

/** Parse a money/number cell: strips $, commas, currency suffixes, whitespace. */
export function parseNumber(value: string | undefined | null): number | null {
  if (value == null) return null;
  const cleaned = value.replace(/[$,\s]/g, "").replace(/NZD|USD/gi, "");
  if (cleaned === "" || cleaned === "-") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

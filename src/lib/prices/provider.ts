import { fetchHistoricalPrice as fetchCoinGecko, type HistoricalPrice } from "./coingecko";
import { fetchHistoricalPriceBinance } from "./binance";

/**
 * Fetch a historical daily USD+NZD price for a coin.
 *
 * With COINGECKO_API_KEY set, CoinGecko is tried first (covers every coin),
 * falling back to the keyless Binance+ECB path. Without a key the keyless
 * path is tried first — it covers majors (BTC, ETH, ...) with zero signup.
 */
export async function fetchPrice(
  ticker: string,
  coinGeckoId: string,
  date: string
): Promise<HistoricalPrice> {
  const providers = process.env.COINGECKO_API_KEY
    ? [
        () => fetchCoinGecko(coinGeckoId, date),
        () => fetchHistoricalPriceBinance(ticker, date),
      ]
    : [
        () => fetchHistoricalPriceBinance(ticker, date),
        () => fetchCoinGecko(coinGeckoId, date),
      ];

  let lastError: Error | null = null;
  for (const fetch of providers) {
    try {
      return await fetch();
    } catch (e) {
      lastError = e instanceof Error ? e : new Error(String(e));
    }
  }
  throw lastError ?? new Error(`No price for ${ticker} ${date}`);
}

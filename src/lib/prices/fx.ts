const THROTTLE_MS = 300;
let lastFetchAt = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const memo = new Map<string, number>(); // "CCY|date" -> rate to NZD (in-process)

/** Fiat currencies (other than USD/NZD) converted to NZD via an ECB FX rate. */
export const FX_FIATS = new Set(["GBP", "EUR", "AUD", "CAD", "JPY", "CHF", "SGD"]);

/**
 * Historical rate from `currency` to NZD on a UTC date (YYYY-MM-DD), using
 * frankfurter.dev (ECB reference rates, business days — weekends resolve to the
 * prior business day). Cached in-process. Throws on permanent failure.
 */
export async function fetchFxToNzd(currency: string, date: string): Promise<number> {
  const ccy = currency.toUpperCase();
  if (ccy === "NZD") return 1;
  const key = `${ccy}|${date}`;
  const cached = memo.get(key);
  if (cached !== undefined) return cached;

  const wait = lastFetchAt + THROTTLE_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastFetchAt = Date.now();

  const res = await fetch(`https://api.frankfurter.dev/v1/${date}?base=${ccy}&symbols=NZD`, {
    headers: { accept: "application/json" },
  });
  if (!res.ok) throw new Error(`frankfurter ${res.status} for ${ccy}->NZD ${date}`);
  const body = (await res.json()) as { rates?: { NZD?: number } };
  const rate = body.rates?.NZD;
  if (!rate || !Number.isFinite(rate)) throw new Error(`No ${ccy}->NZD rate for ${date}`);
  memo.set(key, rate);
  return rate;
}

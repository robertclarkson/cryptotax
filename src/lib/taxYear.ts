import { fromZonedTime, toZonedTime } from "date-fns-tz";

const NZ_TZ = "Pacific/Auckland";

/**
 * NZ tax year label for a UTC timestamp: FY ending 31 March.
 * e.g. 2024-06-15 NZT -> 2025 (year ending 31 Mar 2025).
 */
export function taxYearOf(epochMs: number): number {
  const nz = toZonedTime(epochMs, NZ_TZ);
  const month = nz.getMonth(); // 0-based: 3 = April
  return month >= 3 ? nz.getFullYear() + 1 : nz.getFullYear();
}

/** UTC epoch ms of the start of the tax year (1 April, midnight Auckland time). */
export function taxYearStart(taxYear: number): number {
  return fromZonedTime(`${taxYear - 1}-04-01T00:00:00`, NZ_TZ).getTime();
}

/** UTC epoch ms of the exclusive end of the tax year (1 April next, midnight Auckland). */
export function taxYearEnd(taxYear: number): number {
  return fromZonedTime(`${taxYear}-04-01T00:00:00`, NZ_TZ).getTime();
}

/** Label like "FY2025 (1 Apr 2024 – 31 Mar 2025)". */
export function taxYearLabel(taxYear: number): string {
  return `FY${taxYear} (1 Apr ${taxYear - 1} – 31 Mar ${taxYear})`;
}

/** Format a UTC timestamp as an NZ-local date/time string. */
export function formatNzDateTime(epochMs: number): string {
  return new Intl.DateTimeFormat("en-NZ", {
    timeZone: NZ_TZ,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(epochMs);
}

export function formatNzDate(epochMs: number): string {
  return new Intl.DateTimeFormat("en-NZ", {
    timeZone: NZ_TZ,
    dateStyle: "medium",
  }).format(epochMs);
}

/** Convert a datetime-local input value (interpreted as NZ time) to UTC epoch ms. */
export function nzLocalToUtc(local: string): number {
  return fromZonedTime(local, NZ_TZ).getTime();
}

/** Convert UTC epoch ms to a datetime-local input value in NZ time. */
export function utcToNzLocal(epochMs: number): string {
  const nz = toZonedTime(epochMs, NZ_TZ);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${nz.getFullYear()}-${pad(nz.getMonth() + 1)}-${pad(nz.getDate())}T${pad(
    nz.getHours()
  )}:${pad(nz.getMinutes())}`;
}

/** UTC calendar date (YYYY-MM-DD) for a timestamp — matches CoinGecko daily granularity. */
export function utcDateOf(epochMs: number): string {
  return new Date(epochMs).toISOString().slice(0, 10);
}

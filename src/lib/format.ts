const nzdFmt = new Intl.NumberFormat("en-NZ", {
  style: "currency",
  currency: "NZD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const unitsFmt = new Intl.NumberFormat("en-NZ", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 8,
});

export function fmtNzd(value: number): string {
  return nzdFmt.format(value);
}

/** Signed NZD, e.g. +$1,234.56 / −$99.00 */
export function fmtNzdSigned(value: number): string {
  const s = nzdFmt.format(Math.abs(value));
  return value < 0 ? `−${s}` : `+${s}`;
}

export function fmtUnits(value: number): string {
  return unitsFmt.format(value);
}

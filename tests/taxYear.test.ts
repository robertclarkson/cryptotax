import { describe, expect, it } from "vitest";
import { fromZonedTime } from "date-fns-tz";
import { taxYearOf, taxYearStart, taxYearEnd, nzLocalToUtc, utcToNzLocal } from "@/lib/taxYear";

const nz = (local: string) => fromZonedTime(local, "Pacific/Auckland").getTime();

describe("taxYearOf", () => {
  it("puts 31 Mar 11:59pm NZ time in the ending year", () => {
    expect(taxYearOf(nz("2024-03-31T23:59:00"))).toBe(2024);
  });

  it("puts 1 Apr 00:01am NZ time in the next year", () => {
    expect(taxYearOf(nz("2024-04-01T00:01:00"))).toBe(2025);
  });

  it("handles NZDT (daylight time, e.g. January)", () => {
    expect(taxYearOf(nz("2024-01-15T12:00:00"))).toBe(2024);
  });

  it("handles NZST (standard time, e.g. July)", () => {
    expect(taxYearOf(nz("2024-07-15T12:00:00"))).toBe(2025);
  });

  it("uses Auckland local date, not UTC", () => {
    // 31 Mar 13:00 UTC = 1 Apr 02:00 NZDT -> FY boundary already crossed in NZ
    const utc = Date.UTC(2024, 2, 31, 13, 0, 0);
    expect(taxYearOf(utc)).toBe(2025);
  });
});

describe("taxYearStart/End", () => {
  it("spans exactly 1 Apr to 1 Apr Auckland-midnight", () => {
    expect(taxYearStart(2025)).toBe(nz("2024-04-01T00:00:00"));
    expect(taxYearEnd(2025)).toBe(nz("2025-04-01T00:00:00"));
  });

  it("boundaries are consistent with taxYearOf", () => {
    expect(taxYearOf(taxYearStart(2025))).toBe(2025);
    expect(taxYearOf(taxYearEnd(2025) - 1)).toBe(2025);
    expect(taxYearOf(taxYearEnd(2025))).toBe(2026);
  });
});

describe("nz-local <-> utc round trip", () => {
  it("round-trips a datetime-local value", () => {
    const local = "2024-06-15T14:30";
    expect(utcToNzLocal(nzLocalToUtc(local))).toBe(local);
  });
});

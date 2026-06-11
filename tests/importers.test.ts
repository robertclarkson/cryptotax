import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fromZonedTime } from "date-fns-tz";
import { parseEasyCrypto } from "@/lib/importers/easycrypto";
import { parseKraken } from "@/lib/importers/kraken";
import { parseStacked } from "@/lib/importers/stacked";
import { parseXapo } from "@/lib/importers/xapo";
import { parseWirex } from "@/lib/importers/wirex";
import { detectSource } from "@/lib/importers";
import { splitKrakenPair } from "@/lib/importers/columnMaps";

const fixture = (name: string) => readFileSync(path.join(__dirname, "fixtures", name), "utf8");

describe("parseEasyCrypto (real from/to format)", () => {
  const result = parseEasyCrypto(fixture("easycrypto-sample.csv"));

  it("parses all rows with no errors", () => {
    expect(result.errors).toEqual([]);
    expect(result.legs).toHaveLength(5); // 3 fiat trades + 1 two-leg swap
  });

  it("maps sell coin->NZD and buy NZD->coin", () => {
    expect(result.legs[0]).toMatchObject({
      type: "sell", coin: "BTC", units: 0.15, nzdValue: 21532.04, nzdValueSource: "csv", sourceRowId: "3W3NDG",
    });
    expect(result.legs[1]).toMatchObject({
      type: "buy", coin: "BTC", units: 0.05, nzdValue: 2500, nzdValueSource: "csv", sourceRowId: "33ML2E",
    });
  });

  it("interprets dates as NZ local time", () => {
    expect(result.legs[0].timestamp).toBe(
      fromZonedTime("2024-11-12T16:04:06", "Pacific/Auckland").getTime()
    );
  });

  it("emits two linked pending legs for a coin->coin swap", () => {
    const buy = result.legs[3];
    const sell = result.legs[4];
    expect(buy).toMatchObject({ type: "buy", coin: "BTC", units: 0.04, nzdValue: null, rawCurrency: null });
    expect(sell).toMatchObject({ type: "sell", coin: "ETH", units: 1, nzdValue: null, rawCurrency: "COUNTERPART" });
    expect(buy.groupKey).toBe(sell.groupKey);
  });
});

describe("splitKrakenPair", () => {
  it("splits legacy, plain, and slashed pairs", () => {
    expect(splitKrakenPair("XXBTZUSD")).toEqual(["BTC", "USD"]);
    expect(splitKrakenPair("SOLNZD")).toEqual(["SOL", "NZD"]);
    expect(splitKrakenPair("ETHXBT")).toEqual(["ETH", "BTC"]);
    expect(splitKrakenPair("ETH/BTC")).toEqual(["ETH", "BTC"]);
    expect(splitKrakenPair("ADAUSDT")).toEqual(["ADA", "USDT"]);
  });
});

describe("parseKraken", () => {
  const result = parseKraken(fixture("kraken-trades-sample.csv"));

  it("parses all rows with no errors", () => {
    expect(result.errors).toEqual([]);
    expect(result.legs).toHaveLength(4); // 2 single legs + 1 two-leg c2c trade
  });

  it("leaves USD-quoted trades pending with raw USD amounts", () => {
    expect(result.legs[0]).toMatchObject({
      type: "buy", coin: "BTC", units: 0.1, nzdValue: null, nzdValueSource: "pending",
      rawValue: 2800, rawCurrency: "USD", rawFeeValue: 7.28, rawFeeCurrency: "USD",
      sourceRowId: "TSTAAA-AAAAA-111111",
    });
  });

  it("treats NZD-quoted trades as fiat-native", () => {
    expect(result.legs[1]).toMatchObject({
      type: "buy", coin: "SOL", units: 10, nzdValue: 355, nzdValueSource: "csv", feeNzd: 0.92,
    });
  });

  it("emits two linked legs for a crypto-to-crypto trade", () => {
    const base = result.legs[2];
    const quote = result.legs[3];
    expect(base).toMatchObject({
      type: "buy", coin: "ETH", units: 2, nzdValue: null, rawCurrency: null,
      rawFeeValue: 0.000286, rawFeeCurrency: "BTC", sourceRowId: "TSTCCC-CCCCC-333333:base",
    });
    expect(quote).toMatchObject({
      type: "sell", coin: "BTC", units: 0.11, nzdValue: null, rawCurrency: "COUNTERPART",
      sourceRowId: "TSTCCC-CCCCC-333333:quote",
    });
    expect(base.groupKey).toBe(quote.groupKey);
  });

  it("parses Kraken times as UTC", () => {
    expect(result.legs[0].timestamp).toBe(Date.parse("2023-05-10T03:15:22.123Z"));
  });
});

describe("parseStacked", () => {
  const result = parseStacked(fixture("stacked-sample.csv"));

  it("parses buys and sells with no errors", () => {
    expect(result.errors).toEqual([]);
    expect(result.legs).toHaveLength(2);
  });

  it("maps a buy with NZD fee", () => {
    expect(result.legs[0]).toMatchObject({
      type: "buy", coin: "BTC", units: 0.00008843, nzdValue: 10, nzdValueSource: "csv", sourceRowId: "TX1V8YO",
    });
    expect(result.legs[0].feeNzd).toBeCloseTo(0.3, 10);
  });

  it("converts a BTC fee on a sell via the trade's implied price", () => {
    const sell = result.legs[1];
    expect(sell).toMatchObject({ type: "sell", coin: "BTC", units: 0.001, nzdValue: 150 });
    // implied price = 150 / 0.001 = 150000 NZD/BTC; fee = 0.00001 BTC = 1.50 NZD
    expect(sell.feeNzd).toBeCloseTo(1.5, 8);
  });

  it("treats dates as NZ local time", () => {
    expect(result.legs[0].timestamp).toBe(
      fromZonedTime("2026-06-04T16:08:54", "Pacific/Auckland").getTime()
    );
  });
});

describe("parseXapo", () => {
  const result = parseXapo(fixture("xapo-sample.csv"));

  it("imports trades, income, and spends; skips transfers and fiat interest", () => {
    expect(result.errors).toEqual([]);
    expect(result.legs).toHaveLength(5);
    expect(result.skipped).toHaveLength(3); // Received BTC, Daily USD interest, Transaction
  });

  it("maps Exchange BTC to USD as a sell with raw USD value", () => {
    expect(result.legs[0]).toMatchObject({
      type: "sell", kind: "trade", coin: "BTC", units: 0.00154926,
      nzdValue: null, rawValue: 127.15, rawCurrency: "USD",
    });
  });

  it("maps cashback and interest as income acquisitions", () => {
    expect(result.legs[1]).toMatchObject({ type: "buy", kind: "cashback", units: 0.0005046, rawValue: 45.55 });
    expect(result.legs[2]).toMatchObject({ type: "buy", kind: "interest", units: 0.00000123 });
  });

  it("maps subscription fees as spends", () => {
    expect(result.legs[4]).toMatchObject({ type: "sell", kind: "spend", units: 0.00255053, rawValue: 150.6 });
  });

  it("uses the transaction (not processing) timestamp, as UTC", () => {
    expect(result.legs[0].timestamp).toBe(Date.parse("2025-03-30T22:29:11Z"));
  });
});

describe("parseWirex", () => {
  const result = parseWirex(fixture("wirex-sample.csv"));

  it("imports spends and exchanges; skips transfers", () => {
    expect(result.errors).toEqual([]);
    expect(result.legs).toHaveLength(5); // card + atm + fee + 2-leg exchange
    expect(result.skipped).toHaveLength(2); // Money Received, X-Account
  });

  it("maps card payments, ATM withdrawals, and fees as pending spends", () => {
    expect(result.legs[0]).toMatchObject({
      type: "sell", kind: "spend", coin: "BTC", units: 0.00038, nzdValue: null, rawCurrency: null,
    });
    expect(result.legs[1]).toMatchObject({ type: "sell", kind: "spend", units: 0.024936 });
    expect(result.legs[2]).toMatchObject({ type: "sell", kind: "spend", units: 0.000388 });
  });

  it("emits two linked legs for a BTC/WXT exchange", () => {
    const base = result.legs[3];
    const quote = result.legs[4];
    expect(base).toMatchObject({ type: "buy", coin: "BTC", units: 0.014741, rawCurrency: null });
    expect(quote).toMatchObject({ type: "sell", coin: "WXT", units: 51164.9042, rawCurrency: "COUNTERPART" });
    expect(base.groupKey).toBe(quote.groupKey);
  });

  it("parses DD-MM-YYYY dates as UTC", () => {
    expect(result.legs[0].timestamp).toBe(Date.parse("2022-06-05T12:37:32Z"));
  });
});

describe("detectSource", () => {
  it("detects each exchange from headers", () => {
    expect(detectSource(fixture("easycrypto-sample.csv"))).toBe("easycrypto");
    expect(detectSource(fixture("kraken-trades-sample.csv"))).toBe("kraken");
    expect(detectSource(fixture("stacked-sample.csv"))).toBe("stacked");
    expect(detectSource(fixture("xapo-sample.csv"))).toBe("xapo");
    expect(detectSource(fixture("wirex-sample.csv"))).toBe("wirex");
  });
});

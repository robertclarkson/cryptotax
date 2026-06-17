import { describe, expect, it } from "vitest";
import { binanceTradesToLegs } from "@/lib/binance/normalize";
import type { BinanceTrade } from "@/lib/binance/api";

const pairs: Record<string, { base: string; quote: string }> = {
  BTCNZD: { base: "BTC", quote: "NZD" },
  ETHUSDT: { base: "ETH", quote: "USDT" },
  ADABTC: { base: "ADA", quote: "BTC" },
};
const baseQuoteOf = (s: string) => pairs[s] ?? null;

const trade = (partial: Partial<BinanceTrade>): BinanceTrade => ({
  symbol: "BTCNZD",
  id: 1,
  orderId: 10,
  price: "50000",
  qty: "0.1",
  quoteQty: "5000",
  commission: "0",
  commissionAsset: "NZD",
  time: 1620000000000,
  isBuyer: true,
  ...partial,
});

describe("binanceTradesToLegs", () => {
  it("maps an NZD-quoted buy as a fiat-native leg with NZD fee", () => {
    const { legs, errors } = binanceTradesToLegs(
      [trade({ commission: "5.5", commissionAsset: "NZD" })],
      baseQuoteOf
    );
    expect(errors).toEqual([]);
    expect(legs).toHaveLength(1);
    expect(legs[0]).toMatchObject({
      type: "buy", coin: "BTC", units: 0.1, nzdValue: 5000, nzdValueSource: "csv",
      feeNzd: 5.5, sourceRowId: "BTCNZD:1",
    });
  });

  it("maps a stablecoin-quoted sell as two linked c2c legs with BNB fee on the base leg", () => {
    const { legs } = binanceTradesToLegs(
      [trade({ symbol: "ETHUSDT", id: 7, qty: "2", quoteQty: "6400", isBuyer: false, commission: "0.01", commissionAsset: "BNB" })],
      baseQuoteOf
    );
    expect(legs).toHaveLength(2);
    expect(legs[0]).toMatchObject({
      type: "sell", coin: "ETH", units: 2, nzdValue: null, rawCurrency: null,
      rawFeeValue: 0.01, rawFeeCurrency: "BNB", sourceRowId: "ETHUSDT:7:base",
    });
    expect(legs[1]).toMatchObject({
      type: "buy", coin: "USDT", units: 6400, rawCurrency: "COUNTERPART", sourceRowId: "ETHUSDT:7:quote",
    });
    expect(legs[0].groupKey).toBe(legs[1].groupKey);
  });

  it("maps a crypto-quoted buy with the quote leg as the disposal", () => {
    const { legs } = binanceTradesToLegs(
      [trade({ symbol: "ADABTC", id: 9, qty: "1000", quoteQty: "0.02", isBuyer: true, commission: "1", commissionAsset: "ADA" })],
      baseQuoteOf
    );
    expect(legs[0]).toMatchObject({ type: "buy", coin: "ADA", units: 1000, rawFeeCurrency: "ADA" });
    expect(legs[1]).toMatchObject({ type: "sell", coin: "BTC", units: 0.02 });
  });

  it("reports unknown symbols as errors", () => {
    const { legs, errors } = binanceTradesToLegs([trade({ symbol: "MYSTERY" })], baseQuoteOf);
    expect(legs).toHaveLength(0);
    expect(errors[0]).toContain("MYSTERY");
  });
});

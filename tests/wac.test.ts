import { describe, expect, it } from "vitest";
import { computeLedger } from "@/lib/wac";
import type { NormalizedTx } from "@/lib/types";

let nextId = 1;
function tx(partial: Partial<NormalizedTx> & Pick<NormalizedTx, "type" | "coin" | "units">): NormalizedTx {
  return {
    id: nextId++,
    timestamp: nextId * 1000,
    nzdValue: null,
    feeNzd: 0,
    ...partial,
  };
}

describe("computeLedger", () => {
  it("computes WAC across buys and realizes gain on sale (acquisition fees capitalized, disposal fees off proceeds)", () => {
    const txs: NormalizedTx[] = [
      tx({ type: "buy", coin: "BTC", units: 1, nzdValue: 10000, feeNzd: 50, timestamp: 1000 }),
      tx({ type: "buy", coin: "BTC", units: 1, nzdValue: 20000, feeNzd: 50, timestamp: 2000 }),
      tx({ type: "sell", coin: "BTC", units: 0.5, nzdValue: 12000, feeNzd: 30, timestamp: 3000 }),
    ];
    const result = computeLedger(txs);

    expect(result.disposals).toHaveLength(1);
    const d = result.disposals[0];
    // WAC = (10050 + 20050) / 2 = 15050
    expect(d.wacAtSale).toBeCloseTo(15050, 8);
    expect(d.proceeds).toBeCloseTo(11970, 8); // 12000 - 30
    expect(d.costBasis).toBeCloseTo(7525, 8); // 0.5 * 15050
    expect(d.gain).toBeCloseTo(4445, 8);

    const btc = result.holdings.get("BTC")!;
    expect(btc.units).toBeCloseTo(1.5, 12);
    expect(btc.wac).toBeCloseTo(15050, 8); // WAC unchanged by a sale
    expect(btc.totalCost).toBeCloseTo(22575, 8);
    expect(result.warnings).toHaveLength(0);
  });

  it("resets the pool cleanly on sell-to-zero then rebuy", () => {
    const txs: NormalizedTx[] = [
      tx({ type: "buy", coin: "ETH", units: 2, nzdValue: 4000, timestamp: 1000 }),
      tx({ type: "sell", coin: "ETH", units: 2, nzdValue: 6000, timestamp: 2000 }),
      tx({ type: "buy", coin: "ETH", units: 1, nzdValue: 5000, timestamp: 3000 }),
    ];
    const result = computeLedger(txs);

    expect(result.disposals[0].gain).toBeCloseTo(2000, 8);
    const eth = result.holdings.get("ETH")!;
    expect(eth.units).toBe(1);
    expect(eth.wac).toBeCloseTo(5000, 8); // no residual cost from the closed position
  });

  it("processes the sell leg of a same-timestamp crypto-to-crypto trade before the buy leg", () => {
    // Hold 1 BTC at WAC 30000. Trade 0.5 BTC -> 10 ETH when 0.5 BTC is worth 20000 NZD.
    const txs: NormalizedTx[] = [
      tx({ id: 1, type: "buy", coin: "BTC", units: 1, nzdValue: 30000, timestamp: 1000 }),
      // buy leg listed first on purpose; same timestamp as sell leg
      tx({ id: 3, type: "buy", coin: "ETH", units: 10, nzdValue: 20000, feeNzd: 25, timestamp: 5000, counterpartId: 2 }),
      tx({ id: 2, type: "sell", coin: "BTC", units: 0.5, nzdValue: 20000, timestamp: 5000, counterpartId: 3 }),
    ];
    const result = computeLedger(txs);

    const d = result.disposals[0];
    expect(d.coin).toBe("BTC");
    expect(d.wacAtSale).toBeCloseTo(30000, 8); // pre-trade WAC
    expect(d.gain).toBeCloseTo(20000 - 15000, 8);

    const eth = result.holdings.get("ETH")!;
    expect(eth.totalCost).toBeCloseTo(20025, 8); // NZD value + fee capitalized
    expect(result.holdings.get("BTC")!.units).toBeCloseTo(0.5, 12);
  });

  it("warns on oversell, computes anyway, and lets the balance go negative", () => {
    const txs: NormalizedTx[] = [
      tx({ type: "buy", coin: "SOL", units: 5, nzdValue: 500, timestamp: 1000 }),
      tx({ type: "sell", coin: "SOL", units: 8, nzdValue: 1000, timestamp: 2000 }),
    ];
    const result = computeLedger(txs);

    expect(result.warnings).toEqual([
      expect.objectContaining({ kind: "oversell", coin: "SOL", unitsSold: 8, unitsHeld: 5 }),
    ]);
    expect(result.disposals[0].gain).toBeCloseTo(1000 - 8 * 100, 8);
    expect(result.holdings.get("SOL")!.units).toBeCloseTo(-3, 12);
  });

  it("sorts out-of-order input chronologically", () => {
    const txs: NormalizedTx[] = [
      tx({ type: "sell", coin: "BTC", units: 1, nzdValue: 15000, timestamp: 5000 }),
      tx({ type: "buy", coin: "BTC", units: 1, nzdValue: 10000, timestamp: 1000 }),
    ];
    const result = computeLedger(txs);
    expect(result.warnings).toHaveLength(0);
    expect(result.disposals[0].gain).toBeCloseTo(5000, 8);
  });

  it("excludes unresolved-price transactions and emits a warning", () => {
    const txs: NormalizedTx[] = [
      tx({ type: "buy", coin: "BTC", units: 1, nzdValue: 10000, timestamp: 1000 }),
      tx({ type: "buy", coin: "BTC", units: 1, nzdValue: null, timestamp: 2000 }),
    ];
    const result = computeLedger(txs);
    expect(result.warnings).toEqual([
      expect.objectContaining({ kind: "unresolved-price", coin: "BTC" }),
    ]);
    expect(result.holdings.get("BTC")!.units).toBe(1); // unresolved tx excluded
  });

  it("captures end-of-period holdings snapshots", () => {
    const txs: NormalizedTx[] = [
      tx({ type: "buy", coin: "BTC", units: 1, nzdValue: 10000, timestamp: 1000 }),
      tx({ type: "buy", coin: "BTC", units: 1, nzdValue: 20000, timestamp: 3000 }),
    ];
    const result = computeLedger(txs, [2000, 4000]);

    expect(result.snapshots.get(2000)!.get("BTC")!.units).toBe(1);
    expect(result.snapshots.get(2000)!.get("BTC")!.totalCost).toBeCloseTo(10000);
    expect(result.snapshots.get(4000)!.get("BTC")!.units).toBe(2);
  });
});

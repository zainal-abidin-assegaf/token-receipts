import { describe, expect, it } from "vitest";
import { exitFacts, holderFacts, infoFacts, marketFacts, mintFacts, ohlcvFacts, tradeFacts } from "@/lib/facts";
import { evaluate } from "@/lib/rules";
import * as F from "./fixtures/data";

const get = (facts: { id: string; value: unknown }[], id: string) => facts.find((f) => f.id === id)?.value;

describe("facts", () => {
  it("parses market data and picks the deepest pool", () => {
    const m = marketFacts(F.MINT, F.token, F.NOW);
    expect(get(m.facts, "price_usd")).toBe(0.01986);
    expect(get(m.facts, "liquidity_usd")).toBe(845000.5);
    expect(get(m.facts, "market_cap_usd")).toBeUndefined(); // null in API → no fact, never a made-up value
    expect(m.topPool?.address).toBe(F.POOL);
    expect(get(m.facts, "top_pool")).toBe("WOJAK / SOL on pumpswap");
    expect(get(m.facts, "price_change_24h_pct")).toBe(-62.5);
    expect(get(m.facts, "sells_24h")).toBe(5200);
    expect(m.identity.symbol).toBe("WOJAK");
    for (const f of m.facts) expect(f.sourceUrl).toMatch(/^https:\/\//);
  });
  it("parses token info", () => {
    const { facts } = infoFacts(F.MINT, F.info);
    expect(get(facts, "gt_score")).toBeCloseTo(72.7477);
    expect(get(facts, "top10_holders_pct")).toBeCloseTo(32.9547);
    expect(get(facts, "dev_holding_pct")).toBeCloseTo(10.72);
    expect(get(facts, "holder_count")).toBe(19901);
    expect(get(facts, "social_links")).toBe(2);
  });
  it("reads the mint account and Token-2022 extensions", () => {
    const plain = mintFacts(F.MINT, F.mintAccount());
    expect(plain.isMint).toBe(true);
    expect(get(plain.facts, "mint_authority")).toBe("disabled");
    expect(get(plain.facts, "onchain_supply")).toBe(999990000);
    const t22 = mintFacts(F.MINT, F.mintAccount([{ extension: "permanentDelegate", state: { delegate: "X" } }, { extension: "transferFeeConfig", state: { newerTransferFee: { transferFeeBasisPoints: 250 } } }], "spl-token-2022"));
    expect(get(t22.facts, "token_program")).toBe("Token-2022");
    expect(get(t22.facts, "transfer_fee_pct")).toBe(2.5);
    expect(String(get(t22.facts, "risky_extensions"))).toMatch(/permanent delegate/);
    expect(mintFacts(F.MINT, { value: { owner: "x", data: { parsed: { type: "account", info: {} } } } }).isMint).toBe(false);
  });
  it("computes exit cost from two Jupiter quotes", () => {
    const facts = exitFacts(F.MINT, 100, F.buyQuote, F.sellQuote, 6, 0.01986);
    expect(get(facts, "jupiter_buy_price")).toBeCloseTo(100 / 4950);
    expect(get(facts, "roundtrip_loss_pct")).toBeCloseTo(1.9);
    expect(get(facts, "route")).toBe("PumpSwap");
    expect(Number(get(facts, "price_gap_pct"))).toBeCloseTo((100 / 4950 / 0.01986 - 1) * 100);
  });
  it("summarises trades, candles and holders", () => {
    const t = tradeFacts(F.POOL, F.trades, F.NOW);
    expect(get(t, "recent_buy_share_pct")).toBe(25);
    expect(get(t, "recent_unique_wallets")).toBe(3);
    expect(get(t, "recent_largest_trade_usd")).toBe(4000);
    expect(get(t, "recent_trades_span_hours")).toBeCloseTo(2.9667, 3);
    const o = ohlcvFacts(F.POOL, F.ohlcv);
    expect(get(o, "range_high")).toBe(0.053);
    expect(Number(get(o, "biggest_hour_move_pct"))).toBeCloseTo(-58);
    const h = holderFacts(F.MINT, F.holders);
    expect(get(h, "largest_holder_pct")).toBeCloseTo(31.0041);
    expect(get(h, "top5_holders_pct")).toBeCloseTo(39.7541);
  });
});

describe("rules", () => {
  it("flags a crash and dev bag as caution", () => {
    const facts = [...marketFacts(F.MINT, F.token, F.NOW).facts, ...infoFacts(F.MINT, F.info).facts, ...mintFacts(F.MINT, F.mintAccount()).facts];
    const r = evaluate(facts);
    expect(r.flags.map((f) => f.id)).toEqual(expect.arrayContaining(["crash", "dev_bag"]));
    expect(r.verdict).toBe("caution");
  });
  it("calls a permanent-delegate token high risk", () => {
    const facts = [...marketFacts(F.MINT, F.token, F.NOW).facts, ...mintFacts(F.MINT, F.mintAccount([{ extension: "permanentDelegate", state: {} }], "spl-token-2022")).facts];
    expect(evaluate(facts).verdict).toBe("high_risk");
  });
  it("says not enough data when nothing came back", () => {
    expect(evaluate([]).verdict).toBe("not_enough_data");
  });
});

describe("pool depth estimate", () => {
  it("estimates sell impact from the deepest pool's reserve", async () => {
    const { sellImpactFacts } = await import("@/lib/facts");
    const f = sellImpactFacts({ address: "p", name: "x", dex: null, reserveUsd: 20_000 });
    expect(f.find((x) => x.id === "est_sell_impact_1k_pct")?.value).toBeCloseTo((1000 / 11000) * 100);
    expect(evaluate(f).flags.map((x) => x.id)).toContain("impact_meh");
  });
  it("values the sell-back in USD when the test trade used SOL", () => {
    const facts = exitFacts(F.MINT, 100, F.buyQuote, { outAmount: "500000000" }, 6, 0.01986, { symbol: "SOL", decimals: 9, usd: 196 });
    expect(facts.find((x) => x.id === "roundtrip_back_usd")?.value).toBeCloseTo(98);
  });
});

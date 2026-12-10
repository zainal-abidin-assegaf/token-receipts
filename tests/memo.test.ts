import { describe, expect, it } from "vitest";
import { infoFacts, marketFacts } from "@/lib/facts";
import { checkSentence, groundDraft, renderText, templateDraft } from "@/lib/memo";
import { evaluate } from "@/lib/rules";
import * as F from "./fixtures/data";

const facts = [...marketFacts(F.MINT, F.token, F.NOW).facts, ...infoFacts(F.MINT, F.info).facts];
const tok = { name: "Wojak", symbol: "WOJAK" };

describe("grounding", () => {
  it("accepts sentences whose figures are all references", () => {
    expect(checkSentence("Liquidity is {liquidity_usd} with {volume_24h_usd} traded in 24h.", new Set(["liquidity_usd", "volume_24h_usd"]), tok).ok).toBe(true);
    expect(checkSentence("The top 10 wallets hold {top10_holders_pct}.", new Set(["top10_holders_pct"]), tok).ok).toBe(true);
  });
  it("rejects typed numbers and unknown facts", () => {
    expect(checkSentence("Liquidity is about $845K.", new Set(), tok).ok).toBe(false);
    expect(checkSentence("Price fell 62% today.", new Set(), tok).ok).toBe(false);
    expect(checkSentence("It has {made_up_fact} holders.", new Set(["liquidity_usd"]), tok).ok).toBe(false);
  });
  it("allows digits inside the token's own name", () => {
    expect(checkSentence("Pepe2 is thinly traded.", new Set(), { name: "Pepe2", symbol: "PEPE2" }).ok).toBe(true);
  });
  it("drops bad sentences, keeps good ones, and fills values from facts", () => {
    const memo = groundDraft(
      {
        headline: "Caution: {symbol_wrong} WOJAK crashed. Caution: WOJAK has sharp losses.",
        paragraphs: ["WOJAK trades at {price_usd} after a {price_change_24h_pct} move. It is down 60% this week."],
        watch: ["Watch developer selling, they hold {dev_holding_pct}."],
      },
      facts, tok, "gemini", "test-model",
    )!;
    expect(memo.grounding.sentencesDropped).toBe(2);
    expect(memo.grounding.sentencesKept).toBe(3);
    expect(renderText(memo.paragraphs[0], facts)).toBe("WOJAK trades at $0.01986 after a -62.5% move.");
    expect(renderText(memo.watch[0], facts)).toContain("10.7%");
  });
  it("template memo passes its own grounding check", () => {
    const { flags, verdict } = evaluate(facts);
    const memo = groundDraft(templateDraft(tok, facts, flags, verdict), facts, tok, "template")!;
    expect(memo.grounding.sentencesDropped).toBe(0);
    expect(memo.grounding.figures).toBeGreaterThan(5);
  });
});

describe("units", () => {
  it("removes a unit the AI repeats after a value", () => {
    const memo = groundDraft({ headline: "Caution for WOJAK.", paragraphs: ["The pool is {top_pool_age_days} days old and fell {price_change_24h_pct}% while liquidity is ${liquidity_usd}."] }, facts, tok, "gemini")!;
    expect(renderText(memo.paragraphs[0], facts)).toBe("The pool is 37 days old and fell -62.5% while liquidity is $845.0K.");
  });
});

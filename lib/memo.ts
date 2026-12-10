// Turns the AI's draft into a memo where every figure is a reference to a verified fact.
// The AI writes {fact_id} placeholders. Any sentence that contains a number it typed itself,
// or a reference to a fact that does not exist, is dropped and reported.
import { formatFact } from "./format";
import { VERDICT_TEXT, factMap } from "./rules";
import type { Fact, Flag, Memo, MemoPart, TokenIdentity, Verdict } from "./types";

export interface Draft {
  headline?: unknown;
  paragraphs?: unknown;
  watch?: unknown;
}

const PLACEHOLDER = /\{([a-z0-9_]+)\}/g;
// Time windows and labels that are not figures. Anything else with a digit must come from a fact.
const ALLOWED = /\b(24h|24 hours|1h|1 hour|one hour|top[ -]10|top[ -]5|token-2022)\b/gi;

function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?])\s+(?=[A-Z{"'(])/)
    .filter((s) => s.trim().length > 0);
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function checkSentence(sentence: string, known: Set<string>, token: Pick<TokenIdentity, "name" | "symbol">): { ok: boolean; reason?: string; refs: string[] } {
  const refs = [...sentence.matchAll(PLACEHOLDER)].map((m) => m[1]);
  const unknown = refs.filter((r) => !known.has(r));
  if (unknown.length) return { ok: false, reason: `unknown fact ${unknown.join(", ")}`, refs };
  let rest = sentence.replace(PLACEHOLDER, " ").replace(ALLOWED, " ");
  for (const word of [token.name, token.symbol]) if (word) rest = rest.replace(new RegExp(escapeRe(word), "gi"), " ");
  if (/\d/.test(rest)) return { ok: false, reason: "contains a number that is not linked to a source", refs };
  return { ok: true, refs };
}

function toPart(sentence: string): MemoPart {
  const segments: MemoPart["segments"] = [];
  let last = 0;
  for (const m of sentence.matchAll(PLACEHOLDER)) {
    if (m.index! > last) segments.push({ text: sentence.slice(last, m.index) });
    segments.push({ factId: m[1] });
    last = m.index! + m[0].length;
  }
  if (last < sentence.length) segments.push({ text: sentence.slice(last) });
  return { segments };
}

/** The filled-in value already carries its unit, so drop a duplicate unit the AI wrote around it. */
function tidyUnits(part: MemoPart, kinds: Map<string, Fact["kind"]>): MemoPart {
  const seg = part.segments.map((x) => ({ ...x }));
  seg.forEach((x, i) => {
    if (!("factId" in x)) return;
    const k = kinds.get(x.factId);
    const next = seg[i + 1];
    const prev = seg[i - 1];
    if (next && "text" in next) {
      if (k === "days" || k === "hours") next.text = next.text.replace(/^\s*(days?|hours?|hrs?|h)\b/i, "");
      if (k === "pct") next.text = next.text.replace(/^\s*(%|percent\b)/i, "");
      if (k === "score") next.text = next.text.replace(/^\s*(\/|out of)\s*(one hundred|hundred)\b/i, "");
    }
    if (prev && "text" in prev && (k === "usd" || k === "price")) prev.text = prev.text.replace(/\$\s*$/, "");
  });
  return { segments: seg };
}

export function groundDraft(draft: Draft, facts: Fact[], token: Pick<TokenIdentity, "name" | "symbol">, writer: Memo["writer"], model?: string): Memo | null {
  const known = new Set(facts.map((f) => f.id));
  const grounding = { sentencesKept: 0, sentencesDropped: 0, dropped: [] as string[], figures: 0 };
  const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : typeof v === "string" ? [v] : []);

  const kinds = new Map(facts.map((f) => [f.id, f.kind]));
  const filterBlock = (text: string): MemoPart | null => {
    const kept: string[] = [];
    for (const s of splitSentences(text)) {
      const c = checkSentence(s, known, token);
      if (c.ok) {
        kept.push(s);
        grounding.sentencesKept++;
        grounding.figures += c.refs.length;
      } else {
        grounding.sentencesDropped++;
        grounding.dropped.push(`${s} (${c.reason})`);
      }
    }
    return kept.length ? tidyUnits(toPart(kept.join(" ")), kinds) : null;
  };

  const headline = strings(draft.headline)[0];
  const head = headline ? filterBlock(headline) : null;
  const paragraphs = strings(draft.paragraphs).map(filterBlock).filter((p): p is MemoPart => p !== null);
  const watch = strings(draft.watch).map(filterBlock).filter((p): p is MemoPart => p !== null);
  if (!head || paragraphs.length === 0) return null;
  return { headline: head, paragraphs, watch, writer, model, grounding };
}

/** Plain-text rendering, used for tests and copy-to-clipboard. */
export function renderText(part: MemoPart, facts: Fact[]): string {
  const m = factMap(facts);
  return part.segments.map((s) => ("text" in s ? s.text : formatFact(m.get(s.factId)!))).join("");
}

/** Fallback writer used when no AI key is set or the AI call fails. Same grounding rules apply. */
export function templateDraft(token: Pick<TokenIdentity, "name" | "symbol">, facts: Fact[], flags: Flag[], verdict: Verdict): Draft {
  const has = new Set(facts.map((f) => f.id));
  const p1: string[] = [];
  if (has.has("price_usd")) p1.push(`${token.symbol} trades at {price_usd}.`);
  if (has.has("liquidity_usd") && has.has("volume_24h_usd")) p1.push(`It has {liquidity_usd} of liquidity and {volume_24h_usd} of volume in the last 24h.`);
  if (has.has("top_pool")) p1.push(`The deepest pool is {top_pool}.`);
  if (has.has("roundtrip_loss_pct")) p1.push(`A test buy and immediate sell of {exit_probe_usd} through Jupiter would lose {roundtrip_loss_pct}.`);
  else if (has.has("est_sell_impact_1k_pct")) p1.push(`Based on the deepest pool's size, selling a thousand dollars' worth would move the price by roughly {est_sell_impact_1k_pct}.`);
  const p2: string[] = [];
  if (has.has("mint_authority") && has.has("freeze_authority")) p2.push(`On-chain, mint authority is {mint_authority} and freeze authority is {freeze_authority}.`);
  if (has.has("top10_holders_pct")) p2.push(`The top 10 wallets hold {top10_holders_pct} of supply.`);
  if (has.has("gt_score")) p2.push(`GeckoTerminal gives it a trust score of {gt_score}.`);
  const bad = flags.filter((f) => f.severity === "danger" || f.severity === "warn");
  const watch = bad.slice(0, 4).map((f) => `${f.title}: ${f.factIds.filter((id) => has.has(id)).map((id) => `{${id}}`).join(", ")}.`);
  return {
    headline: `${VERDICT_TEXT[verdict]}: ${bad.length === 0 ? "no warning signs" : bad.length === 1 ? "one warning sign" : "several warning signs"} found for ${token.symbol}.`,
    paragraphs: [p1.join(" "), p2.join(" ")].filter(Boolean),
    watch,
  };
}

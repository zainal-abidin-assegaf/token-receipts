import "server-only";
import { exitFacts, holderFacts, infoFacts, marketFacts, mintFacts, ohlcvFacts, sellImpactFacts, tradeFacts, type TopPool } from "./facts";
import { formatFact } from "./format";
import { LlmError, askJson, llmEnabled } from "./llm";
import { checkSentence, groundDraft, templateDraft } from "./memo";
import { VERDICT_TEXT, evaluate } from "./rules";
import { Recorder, SOL_MINT, SourceError, USDC_MINT, cg, cgConfig, isAddress, jupQuote, rpc } from "./sources";
import type { AgentEvent, Fact, Report, TokenIdentity } from "./types";

type Emit = (e: AgentEvent) => void;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PROBE_USD = 100;

interface SearchDoc {
  data?: { attributes?: { name?: string; reserve_in_usd?: string }; relationships?: { base_token?: { data?: { id?: string } } } }[];
  included?: { id: string; type: string; attributes?: { symbol?: string; name?: string } }[];
}

/** Ticker or name → mint address, using the deepest matching Solana pool. */
async function resolve(rec: Recorder, query: string): Promise<{ address: string; note: string }> {
  const doc = (await cg(rec, `/onchain/search/pools?query=${encodeURIComponent(query)}&network=solana&include=base_token`, "/onchain/search/pools?query={query}&network=solana")) as SearchDoc;
  const tokens = new Map((doc.included ?? []).filter((i) => i.type === "token").map((t) => [t.id, t.attributes ?? {}]));
  const q = query.replace(/^\$/, "").toLowerCase();
  const pools = (doc.data ?? [])
    .map((p) => {
      const id = p.relationships?.base_token?.data?.id ?? "";
      return { id, sym: tokens.get(id)?.symbol?.toLowerCase(), reserve: Number(p.attributes?.reserve_in_usd ?? 0) };
    })
    .filter((p) => p.id.startsWith("solana_"));
  const exact = pools.filter((p) => p.sym === q);
  const pick = (exact.length ? exact : pools).sort((a, b) => b.reserve - a.reserve)[0];
  if (!pick) throw new SourceError(404, `No Solana pool found for "${query}"`);
  const address = pick.id.replace(/^solana_/, "");
  return { address, note: `"${query}" matched to ${address} (deepest Solana pool${exact.length ? " with that exact ticker" : ""}). Tickers can be copied, so check the address.` };
}

const EXTRA_TOOLS = {
  recent_trades: "Read the latest trades in the deepest pool: buy/sell mix, unique wallets, largest trade, how fresh trading is.",
  price_history_24h: "Read 24 hourly candles of the deepest pool: high, low, biggest one-hour move and when it happened. Use to explain sharp moves.",
  top_holders: "Read the largest holder wallets and their share of supply (needs a paid CoinGecko plan).",
} as const;
type ToolName = keyof typeof EXTRA_TOOLS;

function factSheet(facts: Fact[]) {
  return facts.map((f) => `${f.id} | ${f.label} | ${formatFact(f)} | ${f.provider}`).join("\n");
}

export async function runAgent(input: string, emit: Emit): Promise<Report> {
  const rec = new Recorder();
  const now = Date.now();
  const { plan: cgPlan } = cgConfig();
  const step = (id: string, label: string, status: "running" | "done" | "skipped" | "error", detail?: string) => emit({ type: "step", id, label, status, detail });

  // 1. Resolve the token.
  let address = input.trim();
  let resolvedFrom: string | undefined;
  if (!isAddress(address)) {
    step("resolve", `Find the Solana token for "${address}"`, "running");
    const r = await resolve(rec, address);
    resolvedFrom = r.note;
    address = r.address;
    step("resolve", `Find the Solana token for "${input.trim()}"`, "done", r.note);
  }

  // 2. Core data, in parallel.
  step("market", "CoinGecko: price, liquidity, volume and pools", "running");
  step("info", "CoinGecko: trust score, holders, authorities", "running");
  step("mint", "Solana: read the token's mint account", "running");
  const [marketRes, infoRes, mintRes] = await Promise.allSettled([
    cg(rec, `/onchain/networks/solana/tokens/${address}?include=top_pools`, "/onchain/networks/solana/tokens/{address}?include=top_pools"),
    cg(rec, `/onchain/networks/solana/tokens/${address}/info`, "/onchain/networks/solana/tokens/{address}/info"),
    rpc(rec, "getAccountInfo", [address, { encoding: "jsonParsed", commitment: "confirmed" }]),
  ]);

  const facts: Fact[] = [];
  const identity: TokenIdentity = { address, name: "Unknown token", symbol: "?", imageUrl: null, coingeckoCoinId: null, resolvedFrom };
  let topPool: TopPool | null = null;
  let cgPrice: number | null = null;
  let decimals: number | null = null;

  if (marketRes.status === "fulfilled") {
    const m = marketFacts(address, marketRes.value, now);
    facts.push(...m.facts);
    topPool = m.topPool;
    cgPrice = m.priceUsd;
    decimals = m.decimals;
    Object.assign(identity, Object.fromEntries(Object.entries(m.identity).filter(([, v]) => v !== undefined)));
    step("market", "CoinGecko: price, liquidity, volume and pools", "done", `${m.facts.length} figures`);
  } else {
    const st = marketRes.reason instanceof SourceError ? marketRes.reason.status : 0;
    step("market", "CoinGecko: price, liquidity, volume and pools", "error", st === 404 ? "CoinGecko has no market data for this token" : String(marketRes.reason?.message));
    if (st === 429) throw new SourceError(429, "CoinGecko rate limit reached. Wait a minute and try again.");
  }
  if (infoRes.status === "fulfilled") {
    const i = infoFacts(address, infoRes.value);
    facts.push(...i.facts);
    step("info", "CoinGecko: trust score, holders, authorities", "done", `${i.facts.length} figures`);
  } else step("info", "CoinGecko: trust score, holders, authorities", "error", String(infoRes.reason?.message));
  if (mintRes.status === "fulfilled") {
    const mf = mintFacts(address, mintRes.value);
    if (!mf.isMint) {
      step("mint", "Solana: read the token's mint account", "error", "This address is not a token mint");
      if (marketRes.status !== "fulfilled") throw new SourceError(400, "That address is not a Solana token mint.");
    } else {
      facts.push(...mf.facts);
      decimals = mf.decimals ?? decimals;
      step("mint", "Solana: read the token's mint account", "done", `${mf.facts.length} figures`);
    }
  } else step("mint", "Solana: read the token's mint account", "error", String(mintRes.reason?.message));

  // 3. Can you get out? Estimate from CoinGecko pool depth, then a real Jupiter test: $100 in, everything back out.
  facts.push(...sellImpactFacts(topPool));
  const exitLabel = `Jupiter: quote a $${PROBE_USD} buy, then selling it back`;
  if (address === USDC_MINT || address === SOL_MINT || decimals === null) {
    step("exit", exitLabel, "skipped", address === USDC_MINT || address === SOL_MINT ? "Token is a base asset" : "Decimals unknown");
  } else {
    step("exit", exitLabel, "running");
    const attempt = async (q: { mint: string; symbol: string; decimals: number; usd: number }) => {
      const amount = String(Math.round((PROBE_USD / q.usd) * 10 ** q.decimals));
      const buy = await jupQuote(rec, q.mint, address, amount);
      await sleep(1100); // keyless Jupiter allows about one request per second
      const sell = await jupQuote(rec, address, q.mint, buy.outAmount).catch(() => null);
      facts.push(...exitFacts(address, PROBE_USD, buy, sell, decimals!, cgPrice, q));
      step("exit", exitLabel, "done", `${sell ? "Buy and sell routes found" : "Buy route found, no sell route"} (via ${q.symbol})`);
    };
    // Keyless Jupiter refuses USDC as input, so without a key go through SOL (priced by CoinGecko) first.
    const viaSol = async () => {
      const sp = (await cg(rec, "/simple/price?ids=solana&vs_currencies=usd", "/simple/price?ids=solana&vs_currencies=usd")) as { solana?: { usd?: number } };
      const solUsd = sp.solana?.usd;
      if (!solUsd) throw new SourceError(502, "No SOL price from CoinGecko");
      await attempt({ mint: SOL_MINT, symbol: "SOL", decimals: 9, usd: solUsd });
    };
    const viaUsdc = () => attempt({ mint: USDC_MINT, symbol: "USDC", decimals: 6, usd: 1 });
    const order = process.env.JUP_API_KEY ? [viaUsdc, viaSol] : [viaSol, viaUsdc];
    let lastErr: unknown = null;
    for (const tryRoute of order) {
      try {
        await tryRoute();
        lastErr = null;
        break;
      } catch (e) {
        lastErr = e;
        await sleep(1100);
      }
    }
    if (lastErr) step("exit", exitLabel, "error", `${(lastErr as Error).message}. Using the CoinGecko pool-depth estimate instead.`);
  }

  // 4. Plan follow-up research.
  const base = evaluate(facts);
  const available: ToolName[] = topPool ? ["recent_trades", "price_history_24h"] : [];
  if (cgPlan === "pro") available.push("top_holders");
  let plan: Report["plan"] = { tools: [], reason: "No follow-up tools available.", by: "rules" };
  if (available.length) {
    step("plan", "Agent decides what else to check", "running");
    const rulesPlan = (): Report["plan"] => {
      const t: ToolName[] = ["recent_trades"];
      const ch = facts.find((f) => f.id === "price_change_24h_pct")?.value;
      if (typeof ch === "number" && Math.abs(ch) > 15) t.push("price_history_24h");
      if (available.includes("top_holders")) t.push("top_holders");
      return { tools: t.filter((x) => available.includes(x)), reason: "Rule-based plan: always check recent trades; check price history after a big move; check top holders when the plan allows.", by: "rules" };
    };
    if (llmEnabled()) {
      try {
        const { json } = await askJson(
          "You are a careful crypto due-diligence agent. Pick which extra data to fetch before writing a risk memo. Reply with JSON only.",
          `Token: ${identity.name} (${identity.symbol}) on Solana.\nPreliminary verdict from rules: ${VERDICT_TEXT[base.verdict]}.\nFlags: ${base.flags.map((f) => `${f.severity}: ${f.title}`).join("; ") || "none"}\n\nFacts so far:\n${factSheet(facts)}\n\nTools you may call (pick 1 to ${available.length}):\n${available.map((t) => `- ${t}: ${EXTRA_TOOLS[t]}`).join("\n")}\n\nReturn {"tools": ["tool_name", ...], "reason": "one short sentence, no numbers"}.`,
        );
        const j = json as { tools?: unknown; reason?: unknown };
        const tools = (Array.isArray(j.tools) ? j.tools : []).filter((t): t is ToolName => available.includes(t as ToolName));
        const reason = typeof j.reason === "string" && checkSentence(j.reason, new Set(), identity).ok ? j.reason : "Chosen by the AI agent.";
        plan = tools.length ? { tools: [...new Set(tools)], reason, by: "gemini" } : rulesPlan();
      } catch (e) {
        plan = rulesPlan();
        plan.reason += ` (AI planner unavailable: ${e instanceof LlmError ? e.message.slice(0, 80) : "error"})`;
      }
    } else plan = rulesPlan();
    step("plan", "Agent decides what else to check", "done", `${plan.tools.join(", ")}: ${plan.reason}`);

    // 5. Run the chosen tools.
    for (const t of plan.tools) {
      const label = t === "recent_trades" ? "CoinGecko: recent trades in the deepest pool" : t === "price_history_24h" ? "CoinGecko: 24h hourly price history" : "CoinGecko: top holders";
      step(t, label, "running");
      try {
        if (t === "recent_trades") {
          const j = await cg(rec, `/onchain/networks/solana/pools/${topPool!.address}/trades`, "/onchain/networks/solana/pools/{pool}/trades");
          facts.push(...tradeFacts(topPool!.address, j, now));
        } else if (t === "price_history_24h") {
          const j = await cg(rec, `/onchain/networks/solana/pools/${topPool!.address}/ohlcv/hour?aggregate=1&limit=24`, "/onchain/networks/solana/pools/{pool}/ohlcv/hour");
          facts.push(...ohlcvFacts(topPool!.address, j));
        } else {
          const j = await cg(rec, `/onchain/networks/solana/tokens/${address}/top_holders?holders=10`, "/onchain/networks/solana/tokens/{address}/top_holders");
          facts.push(...holderFacts(address, j));
        }
        step(t, label, "done");
      } catch (e) {
        step(t, label, "error", String((e as Error).message));
      }
    }
  }

  // 6. Final verdict (rules), then the memo (AI, grounded).
  const { flags, verdict } = evaluate(facts);
  step("write", "Write the memo, then check every figure has a source", "running");
  let memo = null;
  if (llmEnabled() && facts.length) {
    try {
      const system = [
        "You write short due-diligence memos about Solana tokens for ordinary buyers.",
        "HARD RULE: never type a number, price, percentage or amount yourself. To mention any figure, write its fact id in curly braces, e.g. {liquidity_usd}. The app replaces it with the sourced value, which already includes its unit ($, %, days), so do not add units after it. Sentences with typed digits are deleted.",
        "Be concrete: every paragraph must cite several facts by id. A memo without fact references is useless.",
        "Use only the facts given. Do not guess. Do not give buy/sell advice; describe risks and what they mean.",
        "Match the verdict you are given. Plain English, no hype.",
      ].join("\n");
      const prompt = `Token: ${identity.name} (${identity.symbol}), mint ${address}.\nVerdict (from rules, do not change it): ${VERDICT_TEXT[verdict]}.\nFlags:\n${flags.map((f) => `- ${f.severity}: ${f.title} [${f.factIds.join(", ")}]`).join("\n") || "- none"}\n\nFacts (id | label | value | source):\n${factSheet(facts)}\n\nReturn JSON: {"headline": "max 15 words, starts with the verdict", "paragraphs": ["2 short paragraphs, max 60 words each: market and exit; on-chain control and holders. Cite at least 3 facts in each."], "watch": ["2 to 4 short bullet points: what to check or watch next, each citing a fact"]}`;
      const first = await askJson(system, prompt);
      memo = groundDraft(first.json as Record<string, unknown>, facts, identity, "gemini", first.model);
      // Self-check: if the draft cites too few facts or lost sentences, ask once more with feedback.
      if (!memo || memo.grounding.figures < 5 || memo.grounding.sentencesDropped > 1) {
        step("write", "Write the memo, then check every figure has a source", "running", "First draft was too vague or had unsourced numbers; asking the AI to revise");
        const feedback = `\n\nYour previous draft cited ${memo?.grounding.figures ?? 0} facts and had ${memo?.grounding.sentencesDropped ?? "all"} sentence(s) removed${memo?.grounding.dropped.length ? ` (${memo.grounding.dropped.slice(0, 3).join(" | ")})` : ""}. Rewrite it: cite at least 6 different facts with {id}, and type no digits.`;
        try {
          const second = await askJson(system, prompt + feedback);
          const m2 = groundDraft(second.json as Record<string, unknown>, facts, identity, "gemini", second.model);
          if (m2 && (!memo || m2.grounding.figures - m2.grounding.sentencesDropped > memo.grounding.figures - memo.grounding.sentencesDropped)) memo = m2;
        } catch {
          // keep the first draft
        }
      }
    } catch (e) {
      step("write", "Write the memo, then check every figure has a source", "running", `AI writer unavailable, using template (${e instanceof LlmError ? e.message.slice(0, 80) : "error"})`);
    }
  }
  if (!memo) memo = groundDraft(templateDraft(identity, facts, flags, verdict), facts, identity, "template");
  if (!memo) throw new SourceError(502, "Not enough data to write a memo for this token.");
  const g = memo.grounding;
  step("write", "Write the memo, then check every figure has a source", "done", `${g.figures} figures, all linked to a source${g.sentencesDropped ? `; ${g.sentencesDropped} sentence(s) removed for unsourced numbers` : ""}`);

  return { token: identity, checkedAt: new Date(now).toISOString(), facts, flags, verdict, memo, plan, calls: rec.calls, cgPlan };
}

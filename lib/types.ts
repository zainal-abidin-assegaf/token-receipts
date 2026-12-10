export type FactKind = "usd" | "price" | "pct" | "int" | "num" | "text" | "hours" | "days" | "score";

/** One verifiable figure. The AI can only refer to facts by id; it never types the value. */
export interface Fact {
  id: string;
  label: string;
  value: number | string;
  kind: FactKind;
  /** Where a human can check it (GeckoTerminal, CoinGecko, Solscan, Jupiter). */
  sourceUrl: string;
  /** Which API call produced it, e.g. "CoinGecko GET /onchain/networks/solana/tokens/{address}/info". */
  sourceApi: string;
  provider: "CoinGecko" | "Solana RPC" | "Jupiter";
}

export type Severity = "danger" | "warn" | "info" | "good";

export interface Flag {
  id: string;
  severity: Severity;
  title: string;
  /** Fact ids that back this flag. */
  factIds: string[];
}

export type Verdict = "high_risk" | "caution" | "no_red_flags" | "not_enough_data";

export interface MemoPart {
  /** Plain text and fact references, in order. */
  segments: ({ text: string } | { factId: string })[];
}

export interface Memo {
  headline: MemoPart;
  paragraphs: MemoPart[];
  watch: MemoPart[];
  writer: "gemini" | "template";
  model?: string;
  grounding: { sentencesKept: number; sentencesDropped: number; dropped: string[]; figures: number };
}

export interface TokenIdentity {
  address: string;
  name: string;
  symbol: string;
  imageUrl: string | null;
  coingeckoCoinId: string | null;
  resolvedFrom?: string;
}

export interface RawCall {
  provider: Fact["provider"];
  api: string;
  ok: boolean;
  status?: number;
  ms: number;
  json?: unknown;
  error?: string;
}

export interface Report {
  token: TokenIdentity;
  checkedAt: string;
  facts: Fact[];
  flags: Flag[];
  verdict: Verdict;
  memo: Memo;
  plan: { tools: string[]; reason: string; by: "gemini" | "rules" };
  calls: RawCall[];
  cgPlan: "demo" | "pro";
}

export type AgentEvent =
  | { type: "step"; id: string; label: string; status: "running" | "done" | "skipped" | "error"; detail?: string }
  | { type: "report"; report: Report }
  | { type: "error"; message: string };

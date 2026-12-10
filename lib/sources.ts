import "server-only";
import type { RawCall } from "./types";

// All network access lives here, on the server. API keys never reach the browser.

export function cgConfig() {
  const plan: "demo" | "pro" = (process.env.CG_API_PLAN ?? "demo").toLowerCase() === "pro" ? "pro" : "demo";
  const key = process.env.CG_API_KEY ?? "";
  const c =
    plan === "pro"
      ? { plan, base: "https://pro-api.coingecko.com/api/v3", header: "x-cg-pro-api-key", key }
      : { plan, base: "https://api.coingecko.com/api/v3", header: "x-cg-demo-api-key", key };
  // Only for local tests against a mock server.
  if (process.env.CG_BASE_URL_OVERRIDE) c.base = process.env.CG_BASE_URL_OVERRIDE;
  return c;
}

export class Recorder {
  calls: RawCall[] = [];
  record(call: RawCall) {
    this.calls.push(call);
  }
}

async function timed<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const t = Date.now();
  const v = await fn();
  return [v, Date.now() - t];
}

export class SourceError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** GET a CoinGecko path. `label` is the path with placeholders, shown to users as the source. */
export async function cg(rec: Recorder, path: string, label: string): Promise<unknown> {
  const c = cgConfig();
  const headers: Record<string, string> = { accept: "application/json" };
  if (c.key) headers[c.header] = c.key;
  const api = `CoinGecko GET ${label}`;
  try {
    const [res, ms] = await timed(() => fetch(`${c.base}${path}`, { headers, next: { revalidate: 30 } }));
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      rec.record({ provider: "CoinGecko", api, ok: false, status: res.status, ms, error: body.slice(0, 200) });
      throw new SourceError(res.status, `CoinGecko ${res.status} on ${label}`);
    }
    const json = await res.json();
    rec.record({ provider: "CoinGecko", api, ok: true, status: res.status, ms, json });
    return json;
  } catch (e) {
    if (!(e instanceof SourceError)) {
      rec.record({ provider: "CoinGecko", api, ok: false, ms: 0, error: String((e as Error).message) });
      throw new SourceError(502, `CoinGecko unreachable on ${label}`);
    }
    throw e;
  }
}

export function rpcUrl(): string {
  return process.env.RPC_URL || "https://api.mainnet-beta.solana.com";
}

export async function rpc<T>(rec: Recorder, method: string, params: unknown[]): Promise<T> {
  const api = `Solana RPC ${method}`;
  const [res, ms] = await timed(() =>
    fetch(rpcUrl(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      cache: "no-store",
    }),
  );
  if (!res.ok) {
    rec.record({ provider: "Solana RPC", api, ok: false, status: res.status, ms });
    throw new SourceError(res.status, `Solana RPC ${res.status} on ${method}`);
  }
  const json = await res.json();
  if (json.error) {
    rec.record({ provider: "Solana RPC", api, ok: false, ms, error: json.error.message });
    throw new SourceError(502, `Solana RPC error on ${method}: ${json.error.message}`);
  }
  rec.record({ provider: "Solana RPC", api, ok: true, status: res.status, ms, json: json.result });
  return json.result as T;
}

export function jupBase() {
  return process.env.JUP_BASE_URL_OVERRIDE || "https://api.jup.ag";
}

export interface JupQuote {
  outAmount: string;
  routePlan?: { swapInfo?: { label?: string } }[];
}

/**
 * Quote only (no transaction). With JUP_API_KEY: Swap API v2 GET /swap/v2/order without a taker.
 * Without a key: legacy keyless GET /swap/v1/quote.
 */
export async function jupQuote(rec: Recorder, inputMint: string, outputMint: string, amount: string): Promise<JupQuote> {
  const key = process.env.JUP_API_KEY;
  const qs = new URLSearchParams({ inputMint, outputMint, amount, slippageBps: "300" });
  const headers: Record<string, string> = { accept: "application/json" };
  if (key) headers["x-api-key"] = key;
  const path = key ? "/swap/v2/order" : "/swap/v1/quote";
  const api = `Jupiter GET ${path}`;
  const [res, ms] = await timed(() => fetch(`${jupBase()}${path}?${qs}`, { headers, cache: "no-store", signal: AbortSignal.timeout(15_000) }));
  const json = (await res.json().catch(() => null)) as (JupQuote & { error?: string; errorCode?: unknown; errorMessage?: string }) | null;
  if (!res.ok || !json || !json.outAmount || json.outAmount === "0") {
    const msg = json?.error || json?.errorMessage || `HTTP ${res.status}`;
    rec.record({ provider: "Jupiter", api, ok: false, status: res.status, ms, error: String(msg).slice(0, 200), json: json ?? undefined });
    throw new SourceError(res.ok ? 404 : res.status, `Jupiter: ${String(msg).slice(0, 120)}`);
  }
  rec.record({ provider: "Jupiter", api, ok: true, status: res.status, ms, json });
  return json;
}

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isAddress = (s: string) => BASE58.test(s);
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qtzA4wB1MSZ8LZ1kLD8RTS7J8F";
export const SOL_MINT = "So11111111111111111111111111111111111111112";

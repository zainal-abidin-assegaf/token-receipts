// Pure parsers: raw API JSON in, verifiable facts out. No network here, so it is unit tested.
import type { Fact, TokenIdentity } from "./types";

const n = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) ? x : null;
};

export const links = {
  gtToken: (a: string) => `https://www.geckoterminal.com/solana/tokens/${a}`,
  gtPool: (p: string) => `https://www.geckoterminal.com/solana/pools/${p}`,
  cgCoin: (id: string) => `https://www.coingecko.com/en/coins/${id}`,
  solscanToken: (a: string) => `https://solscan.io/token/${a}`,
  jup: (a: string) => `https://jup.ag/swap/USDC-${a}`,
};

type FactInput = Omit<Fact, "provider"> & { provider?: Fact["provider"] };
function push(out: Fact[], f: FactInput) {
  out.push({ provider: "CoinGecko", ...f });
}

interface JsonApiDoc {
  data?: { id?: string; attributes?: Record<string, unknown>; relationships?: Record<string, { data?: unknown }> };
  included?: { id: string; type: string; attributes?: Record<string, unknown>; relationships?: Record<string, { data?: { id?: string } }> }[];
}

export interface TopPool {
  address: string;
  name: string;
  dex: string | null;
  reserveUsd: number | null;
}

const TOKEN_API = "/onchain/networks/solana/tokens/{address}?include=top_pools";

/** Facts from GET /onchain/networks/solana/tokens/{address}?include=top_pools */
export function marketFacts(address: string, json: unknown, nowMs: number): { facts: Fact[]; topPool: TopPool | null; priceUsd: number | null; decimals: number | null; identity: Partial<TokenIdentity> } {
  const doc = json as JsonApiDoc;
  const a = doc.data?.attributes ?? {};
  const out: Fact[] = [];
  const api = `CoinGecko GET ${TOKEN_API}`;
  const src = links.gtToken(address);
  const priceUsd = n(a.price_usd);
  if (priceUsd !== null) push(out, { id: "price_usd", label: "Price (USD)", value: priceUsd, kind: "price", sourceUrl: src, sourceApi: api });
  const mcap = n(a.market_cap_usd);
  if (mcap !== null) push(out, { id: "market_cap_usd", label: "Market cap", value: mcap, kind: "usd", sourceUrl: src, sourceApi: api });
  const fdv = n(a.fdv_usd);
  if (fdv !== null) push(out, { id: "fdv_usd", label: "Fully diluted valuation", value: fdv, kind: "usd", sourceUrl: src, sourceApi: api });
  const liq = n(a.total_reserve_in_usd);
  if (liq !== null) push(out, { id: "liquidity_usd", label: "Liquidity across pools", value: liq, kind: "usd", sourceUrl: src, sourceApi: api });
  const vol = n((a.volume_usd as Record<string, unknown> | undefined)?.h24);
  if (vol !== null) push(out, { id: "volume_24h_usd", label: "24h trading volume", value: vol, kind: "usd", sourceUrl: src, sourceApi: api });
  if (vol !== null && liq !== null && liq > 0)
    push(out, { id: "volume_to_liquidity", label: "24h volume ÷ liquidity", value: Math.round((vol / liq) * 100) / 100, kind: "num", sourceUrl: src, sourceApi: `${api} (computed)` });
  const lastTrade = typeof a.last_trade_timestamp === "number" ? a.last_trade_timestamp : n(a.last_trade_timestamp);
  if (lastTrade !== null) {
    const ms = lastTrade > 1e12 ? lastTrade : lastTrade * 1000;
    push(out, { id: "last_trade_hours_ago", label: "Time since last trade", value: Math.max(0, (nowMs - ms) / 3.6e6), kind: "hours", sourceUrl: src, sourceApi: api });
  }

  // Pick the deepest pool from the included top pools.
  const pools = (doc.included ?? []).filter((i) => i.type === "pool");
  let top: TopPool | null = null;
  let topAttrs: Record<string, unknown> = {};
  for (const p of pools) {
    const pa = p.attributes ?? {};
    const reserve = n(pa.reserve_in_usd);
    if (!top || (reserve ?? -1) > (top.reserveUsd ?? -1)) {
      top = {
        address: String(pa.address ?? p.id.replace(/^solana_/, "")),
        name: String(pa.name ?? "pool"),
        dex: p.relationships?.dex?.data?.id ?? null,
        reserveUsd: reserve,
      };
      topAttrs = pa;
    }
  }
  if (top) {
    const papi = `${api} → top pool`;
    const psrc = links.gtPool(top.address);
    push(out, { id: "top_pool", label: "Deepest pool", value: `${top.name}${top.dex ? ` on ${top.dex}` : ""}`, kind: "text", sourceUrl: psrc, sourceApi: papi });
    if (top.reserveUsd !== null) push(out, { id: "top_pool_liquidity_usd", label: "Deepest pool liquidity", value: top.reserveUsd, kind: "usd", sourceUrl: psrc, sourceApi: papi });
    const created = typeof topAttrs.pool_created_at === "string" ? Date.parse(topAttrs.pool_created_at) : NaN;
    if (Number.isFinite(created)) push(out, { id: "top_pool_age_days", label: "Deepest pool age", value: Math.max(0, (nowMs - created) / 8.64e7), kind: "days", sourceUrl: psrc, sourceApi: papi });
    const pc = (topAttrs.price_change_percentage ?? {}) as Record<string, unknown>;
    const c1 = n(pc.h1);
    if (c1 !== null) push(out, { id: "price_change_1h_pct", label: "Price change 1h", value: c1, kind: "pct", sourceUrl: psrc, sourceApi: papi });
    const c24 = n(pc.h24);
    if (c24 !== null) push(out, { id: "price_change_24h_pct", label: "Price change 24h", value: c24, kind: "pct", sourceUrl: psrc, sourceApi: papi });
    const tx = ((topAttrs.transactions ?? {}) as Record<string, Record<string, unknown>>).h24 ?? {};
    const buys = n(tx.buys), sells = n(tx.sells), buyers = n(tx.buyers), sellers = n(tx.sellers);
    if (buys !== null) push(out, { id: "buys_24h", label: "Buys in 24h (deepest pool)", value: buys, kind: "int", sourceUrl: psrc, sourceApi: papi });
    if (sells !== null) push(out, { id: "sells_24h", label: "Sells in 24h (deepest pool)", value: sells, kind: "int", sourceUrl: psrc, sourceApi: papi });
    if (buyers !== null) push(out, { id: "buyers_24h", label: "Unique buyers 24h", value: buyers, kind: "int", sourceUrl: psrc, sourceApi: papi });
    if (sellers !== null) push(out, { id: "sellers_24h", label: "Unique sellers 24h", value: sellers, kind: "int", sourceUrl: psrc, sourceApi: papi });
  }
  push(out, { id: "pool_count", label: "Pools returned", value: pools.length, kind: "int", sourceUrl: src, sourceApi: api });

  return {
    facts: out,
    topPool: top,
    priceUsd,
    decimals: n(a.decimals),
    identity: {
      name: typeof a.name === "string" ? a.name : undefined,
      symbol: typeof a.symbol === "string" ? a.symbol : undefined,
      imageUrl: typeof a.image_url === "string" && a.image_url.startsWith("http") ? a.image_url : null,
      coingeckoCoinId: typeof a.coingecko_coin_id === "string" ? a.coingecko_coin_id : null,
    },
  };
}

const INFO_API = "CoinGecko GET /onchain/networks/solana/tokens/{address}/info";

/** Facts from GET /onchain/networks/solana/tokens/{address}/info */
export function infoFacts(address: string, json: unknown): { facts: Fact[]; categories: string[] } {
  const a = (json as JsonApiDoc).data?.attributes ?? {};
  const out: Fact[] = [];
  const src = links.gtToken(address);
  const base = { sourceUrl: src, sourceApi: INFO_API };
  const score = n(a.gt_score);
  if (score !== null) push(out, { id: "gt_score", label: "GeckoTerminal trust score", value: score, kind: "score", ...base });
  if (typeof a.gt_verified === "boolean") push(out, { id: "gt_verified", label: "Verified on GeckoTerminal", value: a.gt_verified ? "yes" : "no", kind: "text", ...base });
  const holders = (a.holders ?? {}) as { count?: unknown; distribution_percentage?: Record<string, unknown> };
  const hc = n(holders.count);
  if (hc !== null) push(out, { id: "holder_count", label: "Holders", value: hc, kind: "int", ...base });
  const top10 = n(holders.distribution_percentage?.top_10);
  if (top10 !== null) push(out, { id: "top10_holders_pct", label: "Supply held by top 10 wallets", value: top10, kind: "pct", ...base });
  for (const k of ["mint_authority", "freeze_authority", "is_honeypot"] as const) {
    if (typeof a[k] === "string") {
      const label = k === "is_honeypot" ? "Honeypot (CoinGecko)" : `${k === "mint_authority" ? "Mint" : "Freeze"} authority (CoinGecko)`;
      push(out, { id: `cg_${k}`, label, value: a[k] as string, kind: "text", ...base });
    }
  }
  const dev = n(a.developer_holding_percentage);
  if (dev !== null) push(out, { id: "dev_holding_pct", label: "Supply held by developer wallet", value: dev, kind: "pct", ...base });
  const lp = a.launchpad_details as { graduation_percentage?: unknown; completed?: unknown } | undefined;
  if (lp && lp.completed === false) {
    const g = n(lp.graduation_percentage);
    push(out, { id: "bonding_curve_progress_pct", label: "Still on launchpad bonding curve (progress)", value: g ?? 0, kind: "pct", ...base });
  }
  const categories = Array.isArray(a.categories) ? (a.categories as unknown[]).filter((c): c is string => typeof c === "string") : [];
  if (categories.length) push(out, { id: "categories", label: "Categories", value: categories.slice(0, 4).join(", "), kind: "text", ...base });
  const socials = [a.twitter_handle, a.telegram_handle, ...(Array.isArray(a.websites) ? a.websites : [])].filter(Boolean).length;
  push(out, { id: "social_links", label: "Website / social links listed", value: socials, kind: "int", ...base });
  return { facts: out, categories };
}

interface MintAccount {
  value: null | {
    owner: string;
    data: { program?: string; parsed?: { type?: string; info?: Record<string, unknown> } } | unknown[];
  };
}

const RISKY_EXTENSIONS: Record<string, string> = {
  permanentDelegate: "permanent delegate (issuer can move anyone's tokens)",
  transferHook: "transfer hook (custom code runs on every transfer)",
  nonTransferable: "non-transferable",
  pausableConfig: "pausable (issuer can pause transfers)",
  defaultAccountState: "default account state",
  confidentialTransferMint: "confidential transfers",
};

/** Facts from Solana RPC getAccountInfo(mint, jsonParsed). */
export function mintFacts(address: string, result: unknown): { facts: Fact[]; decimals: number | null; isMint: boolean } {
  const r = result as MintAccount;
  const out: Fact[] = [];
  const base = { sourceUrl: links.solscanToken(address), sourceApi: "Solana RPC getAccountInfo (jsonParsed)", provider: "Solana RPC" as const };
  const data = r?.value?.data;
  const parsed = data && !Array.isArray(data) ? (data as { program?: string; parsed?: { type?: string; info?: Record<string, unknown> } }) : null;
  if (!parsed?.parsed || parsed.parsed.type !== "mint") return { facts: out, decimals: null, isMint: false };
  const info = parsed.parsed.info ?? {};
  const program = parsed.program === "spl-token-2022" ? "Token-2022" : "SPL Token";
  push(out, { id: "token_program", label: "Token program", value: program, kind: "text", ...base });
  push(out, { id: "mint_authority", label: "Mint authority (can create new supply)", value: info.mintAuthority ? "enabled" : "disabled", kind: "text", ...base });
  push(out, { id: "freeze_authority", label: "Freeze authority (can freeze holders)", value: info.freezeAuthority ? "enabled" : "disabled", kind: "text", ...base });
  const decimals = n(info.decimals);
  const supply = n(info.supply);
  if (supply !== null && decimals !== null) push(out, { id: "onchain_supply", label: "Supply on-chain", value: supply / 10 ** decimals, kind: "num", ...base });
  const exts = Array.isArray(info.extensions) ? (info.extensions as { extension?: string; state?: Record<string, unknown> }[]) : [];
  const risky: string[] = [];
  for (const e of exts) {
    if (!e.extension) continue;
    if (e.extension === "transferFeeConfig") {
      const fee = n((e.state?.newerTransferFee as Record<string, unknown> | undefined)?.transferFeeBasisPoints);
      if (fee !== null && fee > 0) push(out, { id: "transfer_fee_pct", label: "Transfer fee on every transfer", value: fee / 100, kind: "pct", ...base });
    } else if (e.extension === "defaultAccountState") {
      if (e.state?.accountState === "frozen") risky.push("new accounts start frozen");
    } else if (RISKY_EXTENSIONS[e.extension]) {
      risky.push(RISKY_EXTENSIONS[e.extension]);
    }
  }
  if (program === "Token-2022") push(out, { id: "risky_extensions", label: "Token-2022 extensions to watch", value: risky.length ? risky.join("; ") : "none", kind: "text", ...base });
  return { facts: out, decimals, isMint: true };
}

/** Facts from two Jupiter quotes: $100 USDC → token, then that amount back → USDC. */
export function exitFacts(
  address: string,
  probeUsd: number,
  buy: { outAmount: string; routePlan?: { swapInfo?: { label?: string } }[] },
  sell: { outAmount: string } | null,
  decimals: number,
  cgPrice: number | null,
  quote: { symbol: string; decimals: number; usd: number } = { symbol: "USDC", decimals: 6, usd: 1 },
): Fact[] {
  const out: Fact[] = [];
  const base = { sourceUrl: links.jup(address), sourceApi: `Jupiter swap quote (via ${quote.symbol})`, provider: "Jupiter" as const };
  const tokens = Number(buy.outAmount) / 10 ** decimals;
  push(out, { id: "exit_probe_usd", label: "Test trade size", value: probeUsd, kind: "usd", ...base });
  if (tokens > 0) {
    const buyPrice = probeUsd / tokens;
    push(out, { id: "jupiter_buy_price", label: "Price you would pay via Jupiter", value: buyPrice, kind: "price", ...base });
    if (cgPrice && cgPrice > 0)
      push(out, { id: "price_gap_pct", label: "Jupiter price vs CoinGecko price", value: (buyPrice / cgPrice - 1) * 100, kind: "pct", ...base, sourceApi: "Jupiter quote vs CoinGecko price_usd (computed)" });
  }
  const labels = [...new Set((buy.routePlan ?? []).map((r) => r.swapInfo?.label).filter(Boolean))];
  if (labels.length) push(out, { id: "route", label: "Jupiter route", value: labels.join(" → "), kind: "text", ...base });
  if (sell) {
    const back = (Number(sell.outAmount) / 10 ** quote.decimals) * quote.usd;
    push(out, { id: "roundtrip_back_usd", label: "Value back if you sell right away", value: back, kind: "usd", ...base });
    push(out, { id: "roundtrip_loss_pct", label: "Round-trip loss (buy then sell)", value: (1 - back / probeUsd) * 100, kind: "pct", ...base });
  }
  return out;
}

/**
 * Rough price impact of selling into the deepest pool, from CoinGecko's pool reserve.
 * Assumes a simple constant-product pool with half the reserve on each side, so it is labelled an estimate.
 */
export function sellImpactFacts(pool: TopPool | null): Fact[] {
  const out: Fact[] = [];
  if (!pool || !pool.reserveUsd || pool.reserveUsd <= 0) return out;
  const half = pool.reserveUsd / 2;
  const base = { sourceUrl: links.gtPool(pool.address), sourceApi: "CoinGecko pool reserve_in_usd, constant-product estimate (computed)" };
  for (const [usd, id] of [[1_000, "est_sell_impact_1k_pct"], [10_000, "est_sell_impact_10k_pct"]] as const) {
    push(out, { id, label: `Estimated price drop if you sell $${usd.toLocaleString("en-US")} into the deepest pool`, value: (usd / (half + usd)) * 100, kind: "pct", ...base });
  }
  return out;
}

/** Facts from GET /onchain/networks/solana/pools/{pool}/trades */
export function tradeFacts(pool: string, json: unknown, nowMs: number): Fact[] {
  const rows = (((json as { data?: unknown[] })?.data ?? []) as { attributes?: Record<string, unknown> }[]).map((r) => r.attributes ?? {});
  const out: Fact[] = [];
  if (!rows.length) return out;
  const base = { sourceUrl: links.gtPool(pool), sourceApi: "CoinGecko GET /onchain/networks/solana/pools/{pool}/trades" };
  const ts = rows.map((r) => Date.parse(String(r.block_timestamp))).filter(Number.isFinite);
  const buys = rows.filter((r) => r.kind === "buy").length;
  const wallets = new Set(rows.map((r) => r.tx_from_address).filter(Boolean)).size;
  const vols = rows.map((r) => n(r.volume_in_usd) ?? 0);
  push(out, { id: "recent_trades", label: "Recent trades analysed", value: rows.length, kind: "int", ...base });
  push(out, { id: "recent_buy_share_pct", label: "Share of recent trades that are buys", value: (buys / rows.length) * 100, kind: "pct", ...base });
  push(out, { id: "recent_unique_wallets", label: "Unique wallets in recent trades", value: wallets, kind: "int", ...base });
  push(out, { id: "recent_largest_trade_usd", label: "Largest recent trade", value: Math.max(...vols), kind: "usd", ...base });
  if (ts.length) {
    push(out, { id: "recent_trades_span_hours", label: "Time covered by recent trades", value: (Math.max(...ts) - Math.min(...ts)) / 3.6e6, kind: "hours", ...base });
    push(out, { id: "latest_trade_hours_ago", label: "Latest trade in deepest pool", value: Math.max(0, (nowMs - Math.max(...ts)) / 3.6e6), kind: "hours", ...base });
  }
  return out;
}

/** Facts from GET /onchain/networks/solana/pools/{pool}/ohlcv/hour?limit=24 */
export function ohlcvFacts(pool: string, json: unknown): Fact[] {
  const list = ((json as { data?: { attributes?: { ohlcv_list?: number[][] } } })?.data?.attributes?.ohlcv_list ?? []).filter((r) => r.length >= 5);
  const out: Fact[] = [];
  if (list.length < 2) return out;
  const base = { sourceUrl: links.gtPool(pool), sourceApi: "CoinGecko GET /onchain/networks/solana/pools/{pool}/ohlcv/hour" };
  const sorted = [...list].sort((a, b) => a[0] - b[0]);
  const high = Math.max(...sorted.map((r) => r[2]));
  const low = Math.min(...sorted.map((r) => r[3]));
  const last = sorted[sorted.length - 1][4];
  let big = sorted[0];
  for (const r of sorted) if (Math.abs(r[4] / r[1] - 1) > Math.abs(big[4] / big[1] - 1)) big = r;
  push(out, { id: "range_hours", label: "Hourly candles analysed", value: sorted.length, kind: "int", ...base });
  push(out, { id: "range_high", label: "Highest price in window", value: high, kind: "price", ...base });
  push(out, { id: "range_low", label: "Lowest price in window", value: low, kind: "price", ...base });
  push(out, { id: "below_high_pct", label: "Current price vs window high", value: (last / high - 1) * 100, kind: "pct", ...base });
  push(out, { id: "biggest_hour_move_pct", label: "Biggest one-hour move", value: (big[4] / big[1] - 1) * 100, kind: "pct", ...base });
  push(out, { id: "biggest_hour_move_at", label: "When the biggest move happened (UTC)", value: new Date(big[0] * 1000).toISOString().slice(0, 16).replace("T", " "), kind: "text", ...base });
  return out;
}

/** Facts from GET /onchain/networks/solana/tokens/{address}/top_holders (paid plans). */
export function holderFacts(address: string, json: unknown): Fact[] {
  const h = ((json as { data?: { attributes?: { holders?: { percentage?: unknown; label?: unknown }[] } } })?.data?.attributes?.holders ?? []);
  const out: Fact[] = [];
  if (!h.length) return out;
  const base = { sourceUrl: links.gtToken(address), sourceApi: "CoinGecko GET /onchain/networks/solana/tokens/{address}/top_holders" };
  const pct = h.map((x) => n(x.percentage) ?? 0);
  push(out, { id: "largest_holder_pct", label: "Largest single holder", value: pct[0], kind: "pct", ...base });
  if (typeof h[0].label === "string" && h[0].label) push(out, { id: "largest_holder_label", label: "Largest holder label", value: h[0].label, kind: "text", ...base });
  push(out, { id: "top5_holders_pct", label: "Top 5 holders combined", value: pct.slice(0, 5).reduce((s, x) => s + x, 0), kind: "pct", ...base });
  return out;
}

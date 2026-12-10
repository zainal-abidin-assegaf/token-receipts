// Deterministic risk rules. The verdict never depends on the AI, so it is reproducible.
import type { Fact, Flag, Verdict } from "./types";

export function factMap(facts: Fact[]) {
  return new Map(facts.map((f) => [f.id, f]));
}

export function evaluate(facts: Fact[]): { flags: Flag[]; verdict: Verdict } {
  const m = factMap(facts);
  const num = (id: string) => {
    const v = m.get(id)?.value;
    return typeof v === "number" ? v : null;
  };
  const txt = (id: string) => {
    const v = m.get(id)?.value;
    return typeof v === "string" ? v : null;
  };
  const flags: Flag[] = [];
  const add = (id: string, severity: Flag["severity"], title: string, factIds: string[]) => flags.push({ id, severity, title, factIds });

  const liq = num("liquidity_usd");
  if (liq !== null) {
    if (liq < 10_000) add("liq_tiny", "danger", "Very thin liquidity: a small sell can crash the price", ["liquidity_usd"]);
    else if (liq < 100_000) add("liq_low", "warn", "Low liquidity", ["liquidity_usd"]);
    else if (liq >= 1_000_000) add("liq_ok", "good", "Deep liquidity", ["liquidity_usd"]);
  }

  const loss = num("roundtrip_loss_pct");
  if (loss !== null) {
    if (loss > 20) add("exit_bad", "danger", "Buying then selling right away loses a lot", ["roundtrip_loss_pct", "exit_probe_usd"]);
    else if (loss > 5) add("exit_meh", "warn", "Noticeable cost to get in and out", ["roundtrip_loss_pct", "exit_probe_usd"]);
    else add("exit_ok", "good", "Jupiter found a cheap way in and out", ["roundtrip_loss_pct", "exit_probe_usd"]);
  }
  if (loss === null) {
    const imp = num("est_sell_impact_1k_pct");
    if (imp !== null && imp > 25) add("impact_bad", "danger", "Selling even $1,000 would move the price a lot", ["est_sell_impact_1k_pct"]);
    else if (imp !== null && imp > 5) add("impact_meh", "warn", "Selling $1,000 would noticeably move the price", ["est_sell_impact_1k_pct"]);
  }
  const gap = num("price_gap_pct");
  if (gap !== null && Math.abs(gap) > 5) add("price_gap", "warn", "Jupiter price differs from CoinGecko market price", ["price_gap_pct", "jupiter_buy_price", "price_usd"]);

  if (txt("mint_authority") === "enabled") add("mint_auth", "warn", "Issuer can still create new tokens", ["mint_authority"]);
  if (txt("freeze_authority") === "enabled") add("freeze_auth", "warn", "Issuer can freeze token accounts", ["freeze_authority"]);
  const ext = txt("risky_extensions");
  if (ext && ext !== "none") add("t22_ext", /permanent delegate|non-transferable|frozen|pausable/.test(ext) ? "danger" : "warn", "Token-2022 extensions give the issuer extra powers", ["risky_extensions"]);
  const fee = num("transfer_fee_pct");
  if (fee !== null && fee > 0) add("transfer_fee", fee >= 5 ? "danger" : "warn", "Every transfer pays a fee", ["transfer_fee_pct"]);

  if (txt("cg_is_honeypot") === "yes") add("honeypot", "danger", "CoinGecko flags this token as a honeypot", ["cg_is_honeypot"]);

  const score = num("gt_score");
  if (score !== null) {
    if (score < 30) add("score_low", "danger", "Very low GeckoTerminal trust score", ["gt_score"]);
    else if (score < 50) add("score_mid", "warn", "Below-average GeckoTerminal trust score", ["gt_score"]);
    else if (score >= 75) add("score_ok", "good", "High GeckoTerminal trust score", ["gt_score"]);
  }

  const top10 = num("top10_holders_pct");
  if (top10 !== null) {
    if (top10 > 80) add("conc_high", "danger", "Top 10 wallets hold most of the supply", ["top10_holders_pct"]);
    else if (top10 > 50) add("conc_mid", "warn", "Supply is concentrated in a few wallets", ["top10_holders_pct"]);
  }
  const dev = num("dev_holding_pct");
  if (dev !== null && dev > 10) add("dev_bag", "warn", "Developer wallet still holds a large share", ["dev_holding_pct"]);

  if (m.has("bonding_curve_progress_pct")) add("bonding", "warn", "Still on a launchpad bonding curve, not a normal pool yet", ["bonding_curve_progress_pct"]);

  const age = num("top_pool_age_days");
  if (age !== null && age < 1) add("new_pool", "warn", "Deepest pool is less than a day old", ["top_pool_age_days"]);

  const ch24 = num("price_change_24h_pct");
  if (ch24 !== null && ch24 < -50) add("crash", "warn", "Price fell by more than half in 24h", ["price_change_24h_pct"]);
  if (ch24 !== null && ch24 > 100) add("pump", "warn", "Price more than doubled in 24h", ["price_change_24h_pct"]);

  const last = num("last_trade_hours_ago") ?? num("latest_trade_hours_ago");
  if (last !== null && last > 24) add("stale", "danger", "No trades for over a day", [m.has("last_trade_hours_ago") ? "last_trade_hours_ago" : "latest_trade_hours_ago"]);

  const vol = num("volume_24h_usd");
  if (vol !== null && vol < 1_000) add("no_volume", "warn", "Almost no trading in the last 24h", ["volume_24h_usd"]);

  const share = num("recent_buy_share_pct");
  if (share !== null && share < 25) add("sell_pressure", "warn", "Recent trades are mostly sells", ["recent_buy_share_pct", "recent_trades"]);

  const big = num("largest_holder_pct");
  if (big !== null && big > 30) add("whale", "warn", "One wallet holds a big slice of supply", ["largest_holder_pct"]);

  const order = { danger: 0, warn: 1, info: 2, good: 3 } as const;
  flags.sort((a, b) => order[a.severity] - order[b.severity]);

  const dangers = flags.filter((f) => f.severity === "danger").length;
  const warns = flags.filter((f) => f.severity === "warn").length;
  let verdict: Verdict;
  if (liq === null && !m.has("mint_authority")) verdict = "not_enough_data";
  else if (dangers > 0) verdict = "high_risk";
  else if (warns >= 2) verdict = "caution";
  else if (warns === 1) verdict = "caution";
  else verdict = "no_red_flags";
  return { flags, verdict };
}

export const VERDICT_TEXT: Record<Verdict, string> = {
  high_risk: "High risk",
  caution: "Caution",
  no_red_flags: "No red flags found",
  not_enough_data: "Not enough data",
};

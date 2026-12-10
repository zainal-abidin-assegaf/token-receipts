// Local mock of CoinGecko, Solana RPC, Jupiter and Gemini for offline end-to-end checks.
// Run: node tests/mock-server.ts, then start the app with the *_OVERRIDE env vars (see README).
import http from "node:http";
import * as F from "./fixtures/data.ts";

const json = (res: http.ServerResponse, code: number, body: unknown) => {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

http
  .createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const p = url.pathname;
      if (p.startsWith("/cg/")) {
        if (p.endsWith("/trending_pools")) return json(res, 200, { data: [{ relationships: { base_token: { data: { id: `solana_${F.MINT}` } } } }], included: [{ id: `solana_${F.MINT}`, type: "token", attributes: { address: F.MINT, symbol: "WOJAK", image_url: "missing.png" } }] });
        if (p.endsWith("/search/pools")) return json(res, 200, { data: [{ attributes: { name: "WOJAK / SOL", reserve_in_usd: "840000" }, relationships: { base_token: { data: { id: `solana_${F.MINT}` } } } }], included: [{ id: `solana_${F.MINT}`, type: "token", attributes: { symbol: "WOJAK" } }] });
        if (p.endsWith("/info")) return json(res, 200, F.info);
        if (p.endsWith("/trades")) return json(res, 200, F.trades);
        if (p.includes("/ohlcv/")) return json(res, 200, F.ohlcv);
        if (p.endsWith("/top_holders")) return json(res, 200, F.holders);
        if (p.endsWith(`/tokens/${F.MINT}`)) return json(res, 200, F.token);
        return json(res, 404, { status: { error_message: "not found" } });
      }
      if (p === "/rpc") return json(res, 200, { jsonrpc: "2.0", id: 1, result: F.mintAccount() });
      if (p === "/jup/swap/v1/quote" || p === "/jup/swap/v2/order") return json(res, 200, url.searchParams.get("inputMint") === F.buyQuote.inputMint ? F.buyQuote : F.sellQuote);
      if (p.startsWith("/gem/")) {
        const planner = body.includes("Tools you may call");
        const text = planner
          ? JSON.stringify({ tools: ["recent_trades", "price_history_24h"], reason: "The price crashed, so I want to see who is selling and when the drop happened." })
          : JSON.stringify({
              headline: "Caution: WOJAK has real liquidity but just lost more than half its value.",
              paragraphs: [
                "WOJAK trades at {price_usd} after a {price_change_24h_pct} move in 24h, with {liquidity_usd} of liquidity. A {exit_probe_usd} test trade through Jupiter loses {roundtrip_loss_pct} round trip, so exiting small positions is cheap. The drop was about 58% in one hour.",
                "On-chain, mint authority is {mint_authority} and freeze authority is {freeze_authority}. The developer wallet still holds {dev_holding_pct} and recent trades are {recent_buy_share_pct} buys.",
              ],
              watch: ["Whether the developer wallet sells its {dev_holding_pct}.", "The biggest hourly move was {biggest_hour_move_pct} at {biggest_hour_move_at} UTC."],
            });
        return json(res, 200, { candidates: [{ content: { parts: [{ text }] } }] });
      }
      json(res, 404, {});
    });
  })
  .listen(4010, () => console.log("mock on 4010"));

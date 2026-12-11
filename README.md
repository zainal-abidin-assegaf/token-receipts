# 🧾 Token Receipts

**An AI due-diligence agent for Solana tokens where every number has a receipt.**

Paste a Solana token mint address or ticker. The agent researches the token with CoinGecko data, reads the token's mint account on Solana, and asks Jupiter what a small test trade in and out would cost. Then it writes a short memo for an ordinary buyer.

The AI is not allowed to type numbers. It can only refer to a fact by its id (for example `{liquidity_usd}`), and the app fills in the value from the API response, with a link to where you can check it. Any AI sentence that contains a number it typed itself is deleted and shown in a "grounding check". The verdict (High risk / Caution / No red flags found) comes from fixed, tested rules, not from the AI.

Built for the **Long Tail hackathon (Superteam Earn × CoinGecko), AI Agents track**. Started from scratch on 10 Dec 2026.

**Live app:** https://token-receipts.vercel.app · **Demo video:** https://www.loom.com/share/e72d825d9a4041e2aa7625ced5c8bd65

Real results for JUP from the live app, 10 Dec 2026:

![Memo where every figure links to its source](docs/memo.png)
![Agent log: CoinGecko, Solana, Jupiter, then the AI picks follow-up tools](docs/agent-log.png)
![Receipts table: each figure with its provider and API call](docs/receipts.png)

## What the agent does

1. **Resolve** a ticker to a mint address (deepest matching Solana pool), or take the address as given.
2. **Gather core data in parallel**: CoinGecko token market data and token info, plus the Solana mint account.
3. **Exit test**: an estimate of the price drop from selling $1,000 / $10,000 into the deepest pool (from CoinGecko's pool reserve), then two real Jupiter quotes: $100 in (paid in SOL priced by CoinGecko `/simple/price`, or in USDC when a Jupiter API key is set), then that amount back out. This gives the real round-trip cost and compares Jupiter's price with CoinGecko's.
4. **Plan**: the AI (Gemini) looks at the facts and flags so far and decides which extra tools to call: recent trades, 24h hourly price history, or top holders (paid CoinGecko plans).
5. **Run** those tools, then re-run the risk rules on everything.
6. **Write** the memo with fact references only, then **verify** it: unknown references and typed numbers are removed. If the draft cites too few facts or loses sentences, the agent sends the AI its own grounding report and asks for one revision.

Every step streams live to the "Agent log". The "Receipts" table lists every figure with its provider, API endpoint and a link to GeckoTerminal, Solscan or Jupiter. "Raw API responses" shows the JSON each call returned. "Copy memo with sources" copies the memo with numbered sources.

If no Gemini key is set, or Gemini is unavailable, the agent still runs end to end with a rule-based plan and a template memo that passes the same grounding check.

## How CoinGecko API is used

All market and token data is from the CoinGecko API (onchain / GeckoTerminal endpoints), called server-side so the key never reaches the browser:

| Endpoint | Used for |
|---|---|
| `GET /onchain/networks/solana/tokens/{address}?include=top_pools` | price, FDV, market cap, total liquidity, 24h volume, deepest pool, pool age, 1h/24h price change, buys/sells and unique buyers/sellers |
| `GET /onchain/networks/solana/tokens/{address}/info` | GeckoTerminal trust score, verified status, holder count, top-10 holder share, developer holding, mint/freeze authority and honeypot flags, launchpad bonding-curve status, categories, socials |
| `GET /onchain/networks/solana/pools/{pool}/trades` | (agent tool) buy/sell mix, unique wallets, largest trade, freshness of trading |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/hour` | (agent tool) 24h high/low, biggest one-hour move and when it happened |
| `GET /onchain/networks/solana/tokens/{address}/top_holders` | (agent tool, Analyst plan and above) largest holder and top-5 share |
| `GET /onchain/search/pools?network=solana` | ticker → mint address |
| `GET /onchain/networks/solana/trending_pools` | one-click examples of tokens trending now |

CoinGecko data drives the verdict rules (liquidity, trust score, concentration, crashes, stale trading) and is the source for most figures in the memo. Attribution "Data by CoinGecko" is shown in the header and footer.

## How Solana is used

- **Mint account via Solana RPC** (`getAccountInfo`, jsonParsed): token program (SPL Token or Token-2022), whether the mint authority and freeze authority are still active, on-chain supply, and risky Token-2022 extensions (permanent delegate, transfer fees, transfer hooks, pausable, non-transferable, frozen default state). This is checked on-chain, independently of any API.
- **Jupiter quotes** (Solana's DEX aggregator, Swap API v2 `GET /swap/v2/order` without a taker, so it is a quote only and nothing is signed): a $100 test buy and immediate sell, to measure what it really costs to get in and out on Solana DEXes and whether Jupiter's price matches CoinGecko's.

## Run it yourself

Requirements: Node.js 20+.

```bash
git clone https://github.com/zainal-abidin-assegaf/token-receipts
cd token-receipts
npm install
cp .env.example .env.local   # then fill in the keys
npm run dev                  # http://localhost:3000
```

Keys (all have free options):

- `CG_API_KEY`: CoinGecko Demo key from https://www.coingecko.com/en/api (set `CG_API_PLAN=pro` for Analyst or paid keys)
- `RPC_URL`: Solana mainnet RPC, e.g. a free Helius URL
- `GEMINI_API_KEY`: free key from https://aistudio.google.com/apikey (optional)
- `JUP_API_KEY`: free key from https://developers.jup.ag/portal for the Jupiter exit test (without it the app falls back to the legacy keyless quote endpoint, which may refuse quotes)

Deploy: import the repo in Vercel and add the same environment variables.

### Tests

```bash
npm test          # unit tests: parsers, risk rules, grounding check
npm run typecheck
```

Offline end-to-end check with mocked APIs (no keys needed):

```bash
node tests/mock-server.ts &
CG_BASE_URL_OVERRIDE=http://localhost:4010/cg RPC_URL=http://localhost:4010/rpc \
JUP_BASE_URL_OVERRIDE=http://localhost:4010/jup GEMINI_BASE_URL_OVERRIDE=http://localhost:4010/gem \
GEMINI_API_KEY=test npm run dev
# open http://localhost:3000/?q=wojak  (mock data, not real market data)
```

## Project layout

- `lib/agent.ts`: the agent loop (resolve → gather → exit test → plan → tools → write → verify)
- `lib/facts.ts`: turns raw API JSON into facts with sources (pure, unit tested)
- `lib/rules.ts`: deterministic risk rules and verdict
- `lib/memo.ts`: grounding check and template memo
- `lib/llm.ts`: Gemini client (JSON mode)
- `lib/sources.ts`: CoinGecko, Solana RPC and Jupiter clients
- `app/api/agent/route.ts`: streams agent steps and the report as NDJSON

## Limits

- This is a research tool, not financial advice. "No red flags found" does not mean safe.
- Ticker search can match copycat tokens; the app shows which address it picked.
- CoinGecko's holder data and top-holders endpoint are in beta.
- If Jupiter has no route or is busy, the exit test is skipped and the log shows Jupiter's reason.

## License

MIT. Data by [CoinGecko](https://www.coingecko.com/en/api).

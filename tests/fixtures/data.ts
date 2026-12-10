// Shapes copied from the CoinGecko, Solana RPC and Jupiter API docs. Values are test inputs only.
export const MINT = "8J69rbLTzWWgUJziFY8jeu5tDwEPBwUz4pKBMr5rpump";
export const POOL = "FDrY5i5kuadZ1ik8gPS26qjj9Rw9mpufXMegGC2HNSP7";
export const NOW = Date.parse("2026-12-10T12:00:00Z");

export const token = {
  data: {
    id: `solana_${MINT}`,
    type: "token",
    attributes: {
      address: MINT, name: "Wojak", symbol: "WOJAK", decimals: 6, image_url: "https://example.com/w.png", coingecko_coin_id: "wojak-4",
      price_usd: "0.01986", fdv_usd: "19860000", market_cap_usd: null, total_reserve_in_usd: "845000.5",
      volume_usd: { h24: "1250000" }, total_supply: "999990000000000",
    },
    relationships: { top_pools: { data: [{ id: `solana_${POOL}`, type: "pool" }, { id: "solana_small", type: "pool" }] } },
  },
  included: [
    { id: "solana_small", type: "pool", attributes: { address: "small", name: "WOJAK / USDC", reserve_in_usd: "1000", pool_created_at: "2026-12-01T00:00:00Z", price_change_percentage: { h1: "0", h24: "0" }, transactions: { h24: { buys: 1, sells: 1, buyers: 1, sellers: 1 } } }, relationships: { dex: { data: { id: "orca", type: "dex" } } } },
    { id: `solana_${POOL}`, type: "pool", attributes: { address: POOL, name: "WOJAK / SOL", reserve_in_usd: "840000", pool_created_at: "2026-11-03T20:41:29Z", price_change_percentage: { h1: "-1.2", h24: "-62.5" }, transactions: { h24: { buys: 4000, sells: 5200, buyers: 1500, sellers: 2100 } } }, relationships: { dex: { data: { id: "pumpswap", type: "dex" } } } },
  ],
};

export const info = {
  data: {
    id: `solana_${MINT}`,
    type: "token",
    attributes: {
      address: MINT, name: "Wojak", symbol: "WOJAK", gt_score: 72.7477, gt_verified: true, categories: ["Pump Fun", "Wojak"],
      holders: { count: 19901, distribution_percentage: { top_10: "32.9547", "11_20": "7.1", "21_40": "9.5", rest: "50.4" } },
      mint_authority: "no", freeze_authority: "no", is_honeypot: "unknown", developer_holding_percentage: "10.72",
      twitter_handle: "wojakonx", telegram_handle: null, websites: ["https://wojakmeme.fun"],
    },
  },
};

export const mintAccount = (ext: unknown[] | null = null, program = "spl-token") => ({
  context: { slot: 1 },
  value: {
    owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", lamports: 1461600, executable: false,
    data: { program, space: 82, parsed: { type: "mint", info: { decimals: 6, freezeAuthority: null, isInitialized: true, mintAuthority: null, supply: "999990000000000", ...(ext ? { extensions: ext } : {}) } } },
  },
});

export const buyQuote = { inputMint: "EPjFWdd5AufqSSqeM2qtzA4wB1MSZ8LZ1kLD8RTS7J8F", outputMint: MINT, inAmount: "100000000", outAmount: "4950000000", priceImpactPct: "0.004", routePlan: [{ swapInfo: { label: "PumpSwap" } }] };
export const sellQuote = { outAmount: "98100000", priceImpactPct: "0.005" };

export const trades = {
  data: [
    { id: "1", type: "trade", attributes: { block_timestamp: "2026-12-10T11:58:00Z", kind: "sell", volume_in_usd: "120.5", tx_from_address: "A" } },
    { id: "2", type: "trade", attributes: { block_timestamp: "2026-12-10T11:50:00Z", kind: "buy", volume_in_usd: "4000", tx_from_address: "B" } },
    { id: "3", type: "trade", attributes: { block_timestamp: "2026-12-10T10:00:00Z", kind: "sell", volume_in_usd: "50", tx_from_address: "A" } },
    { id: "4", type: "trade", attributes: { block_timestamp: "2026-12-10T09:00:00Z", kind: "sell", volume_in_usd: "10", tx_from_address: "C" } },
  ],
};

export const ohlcv = {
  data: { attributes: { ohlcv_list: [
    [1765364400, 0.021, 0.022, 0.0195, 0.0199, 1000],
    [1765360800, 0.05, 0.052, 0.02, 0.021, 9000],
    [1765357200, 0.051, 0.053, 0.049, 0.05, 2000],
  ] } },
};

export const holders = { data: { attributes: { holders: [ { rank: 1, address: "x", label: "Raydium", percentage: "31.0041" }, { rank: 2, address: "y", label: null, percentage: "8.75" } ] } } };

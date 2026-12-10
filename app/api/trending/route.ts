import { NextResponse } from "next/server";
import { Recorder, SOL_MINT, USDC_MINT, cg } from "@/lib/sources";

export const dynamic = "force-dynamic";

const SKIP = new Set([SOL_MINT, USDC_MINT, "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"]);

interface Doc {
  data?: { relationships?: { base_token?: { data?: { id?: string } } } }[];
  included?: { id: string; type: string; attributes?: { address?: string; symbol?: string; image_url?: string } }[];
}

// Trending Solana tokens from CoinGecko, used as one-click examples.
export async function GET() {
  try {
    const doc = (await cg(new Recorder(), "/onchain/networks/solana/trending_pools?include=base_token&duration=24h", "/onchain/networks/solana/trending_pools")) as Doc;
    const tokens = new Map((doc.included ?? []).filter((i) => i.type === "token").map((t) => [t.id, t.attributes ?? {}]));
    const seen = new Set<string>();
    const out: { address: string; symbol: string; imageUrl: string | null }[] = [];
    for (const p of doc.data ?? []) {
      const id = p.relationships?.base_token?.data?.id ?? "";
      const t = tokens.get(id);
      const address = t?.address ?? id.replace(/^solana_/, "");
      if (!address || SKIP.has(address) || seen.has(address)) continue;
      seen.add(address);
      out.push({ address, symbol: t?.symbol ?? "?", imageUrl: t?.image_url?.startsWith("http") ? t.image_url : null });
      if (out.length >= 6) break;
    }
    return NextResponse.json({ tokens: out });
  } catch {
    return NextResponse.json({ tokens: [] });
  }
}

import type { Fact } from "./types";

function usd(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

export function price(n: number): string {
  if (n === 0) return "$0";
  if (Math.abs(n) >= 1) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
  // Small prices: keep 4 significant digits.
  return `$${n.toPrecision(4).replace(/\.?0+$/, "")}`;
}

function num(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e12) return `${(n / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function formatFact(f: Pick<Fact, "value" | "kind">): string {
  const v = f.value;
  if (typeof v === "string") return v;
  switch (f.kind) {
    case "usd":
      return usd(v);
    case "price":
      return price(v);
    case "pct":
      return `${v.toFixed(Math.abs(v) >= 10 ? 1 : 2)}%`;
    case "int":
      return Math.round(v).toLocaleString("en-US");
    case "score":
      return `${v.toFixed(1)}/100`;
    case "hours":
      if (v < 1) return `${Math.max(1, Math.round(v * 60))} min`;
      if (v < 48) return `${v.toFixed(1)} h`;
      return `${(v / 24).toFixed(1)} days`;
    case "days":
      if (v < 2) return `${(v * 24).toFixed(1)} h`;
      return `${Math.round(v).toLocaleString("en-US")} days`;
    default:
      return num(v);
  }
}

export const shortAddr = (a: string) => (a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);

import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Token Receipts: an AI due-diligence agent for Solana tokens",
  description: "Check a Solana token before you buy. An AI agent researches it with CoinGecko data, the on-chain mint account and a Jupiter test trade. Every figure links to its source.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

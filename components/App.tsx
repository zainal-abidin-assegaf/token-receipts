"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatFact, shortAddr } from "@/lib/format";
import { links } from "@/lib/facts";
import type { AgentEvent, Fact, MemoPart, Report } from "@/lib/types";

const VERDICT: Record<Report["verdict"], { text: string; cls: string }> = {
  high_risk: { text: "High risk", cls: "danger" },
  caution: { text: "Caution", cls: "warn" },
  no_red_flags: { text: "No red flags found", cls: "good" },
  not_enough_data: { text: "Not enough data", cls: "info" },
};

const EXAMPLES = [
  { symbol: "JUP", address: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
  { symbol: "BONK", address: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
];

type Step = Extract<AgentEvent, { type: "step" }>;
const ICON: Record<Step["status"], string> = { running: "◌", done: "✓", skipped: "–", error: "✕" };

function Part({ part, index, facts }: { part: MemoPart; index: Map<string, number>; facts: Map<string, Fact> }) {
  return (
    <>
      {part.segments.map((s, i) => {
        if ("text" in s) return <span key={i}>{s.text}</span>;
        const f = facts.get(s.factId);
        if (!f) return null;
        const n = index.get(s.factId)!;
        return (
          <a key={i} className="fig" href={`#fact-${f.id}`} title={`${f.label} · ${f.sourceApi}`}>
            {formatFact(f)}
            <sup>{n}</sup>
          </a>
        );
      })}
    </>
  );
}

function memoText(r: Report): string {
  const facts = new Map(r.facts.map((f) => [f.id, f]));
  const idx = new Map(r.facts.map((f, i) => [f.id, i + 1]));
  const t = (p: MemoPart) => p.segments.map((s) => ("text" in s ? s.text : `${formatFact(facts.get(s.factId)!)} [${idx.get(s.factId)}]`)).join("");
  const used = [...new Set([r.memo.headline, ...r.memo.paragraphs, ...r.memo.watch].flatMap((p) => p.segments.flatMap((s) => ("factId" in s ? [s.factId] : []))))];
  return [
    `${r.token.name} (${r.token.symbol}) · ${r.token.address}`,
    t(r.memo.headline),
    "",
    ...r.memo.paragraphs.map(t),
    "",
    ...r.memo.watch.map((w) => `- ${t(w)}`),
    "",
    "Sources:",
    ...used.map((id) => `[${idx.get(id)}] ${facts.get(id)!.label}: ${facts.get(id)!.sourceApi} · ${facts.get(id)!.sourceUrl}`),
    "",
    `Checked ${r.checkedAt}. Data by CoinGecko. Not financial advice.`,
  ].join("\n");
}

export default function App() {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<Step[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trending, setTrending] = useState<{ address: string; symbol: string; imageUrl: string | null }[]>([]);
  const [copied, setCopied] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/trending")
      .then((r) => r.json())
      .then((j) => setTrending(j.tokens ?? []))
      .catch(() => {});
    const initial = new URLSearchParams(window.location.search).get("q");
    if (initial) {
      setQ(initial);
      run(initial);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function run(input: string) {
    const v = input.trim();
    if (!v || busy) return;
    setBusy(true);
    setSteps([]);
    setReport(null);
    setError(null);
    setCopied(false);
    window.history.replaceState(null, "", `?q=${encodeURIComponent(v)}`);
    try {
      const res = await fetch(`/api/agent?q=${encodeURIComponent(v)}`);
      if (!res.body) throw new Error("No response");
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const e = JSON.parse(line) as AgentEvent;
          if (e.type === "step")
            setSteps((s) => {
              const i = s.findIndex((x) => x.id === e.id);
              if (i < 0) return [...s, e];
              const copy = [...s];
              copy[i] = { ...e, detail: e.detail ?? copy[i].detail };
              return copy;
            });
          else if (e.type === "report") {
            setReport(e.report);
            setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
          } else setError(e.message);
        }
      }
    } catch (e) {
      setError(String((e as Error).message));
    } finally {
      setBusy(false);
    }
  }

  const facts = useMemo(() => new Map((report?.facts ?? []).map((f) => [f.id, f])), [report]);
  const index = useMemo(() => new Map((report?.facts ?? []).map((f, i) => [f.id, i + 1])), [report]);
  const v = report ? VERDICT[report.verdict] : null;

  return (
    <main>
      <header className="top">
        <div className="brand">🧾 Token Receipts</div>
        <a className="attr small" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
          Data by CoinGecko
        </a>
      </header>

      <section className="hero">
        <h1>Check a Solana token before you buy.</h1>
        <p className="tagline">
          An AI agent researches the token with CoinGecko market data, the token&apos;s on-chain mint account and a Jupiter test trade.
          It never types a number itself: <b>every figure in the memo links to its source.</b>
        </p>
        <form
          className="search"
          onSubmit={(e) => {
            e.preventDefault();
            run(q);
          }}
        >
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Token mint address or ticker, e.g. JUP" spellCheck={false} aria-label="Token address or ticker" />
          <button className="primary" disabled={busy || !q.trim()}>
            {busy ? "Agent working…" : "Run agent"}
          </button>
        </form>
        <div className="chips">
          <span className="muted small">Try:</span>
          {EXAMPLES.map((t) => (
            <button key={t.address} className="chip" disabled={busy} onClick={() => { setQ(t.address); run(t.address); }}>
              {t.symbol}
            </button>
          ))}
          {trending.length > 0 && <span className="muted small">Trending on Solana now (CoinGecko):</span>}
          {trending.map((t) => (
            <button key={t.address} className="chip" disabled={busy} onClick={() => { setQ(t.address); run(t.address); }}>
              {t.imageUrl ? <img src={t.imageUrl} alt="" /> : null}
              {t.symbol}
            </button>
          ))}
        </div>
      </section>

      {steps.length > 0 && (
        <section className="panel steps">
          <h2>Agent log</h2>
          <ol>
            {steps.map((s) => (
              <li key={s.id} className={`st ${s.status}`}>
                <span className="ic">{ICON[s.status]}</span>
                <span>
                  {s.label}
                  {s.detail ? <span className="muted small"> · {s.detail}</span> : null}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {error && <p className="error notice">{error}</p>}

      {report && v && (
        <div ref={resultRef}>
          <section className="panel token">
            <div className="tok">
              {report.token.imageUrl ? <img src={report.token.imageUrl} alt="" /> : <span className="ph" />}
              <div>
                <div className="tname">
                  {report.token.name} <span className="muted">{report.token.symbol}</span>
                </div>
                <div className="small muted mono">
                  {report.token.address} ·{" "}
                  <a href={links.gtToken(report.token.address)} target="_blank" rel="noreferrer">GeckoTerminal</a>
                  {report.token.coingeckoCoinId ? (
                    <>
                      {" · "}
                      <a href={links.cgCoin(report.token.coingeckoCoinId)} target="_blank" rel="noreferrer">CoinGecko</a>
                    </>
                  ) : null}
                  {" · "}
                  <a href={links.solscanToken(report.token.address)} target="_blank" rel="noreferrer">Solscan</a>
                </div>
              </div>
              <span className={`verdict ${v.cls}`}>{v.text}</span>
            </div>
            {report.token.resolvedFrom && <p className="notice small">{report.token.resolvedFrom}</p>}
          </section>

          <section className="panel memo">
            <div className="memo-head">
              <h2>
                <Part part={report.memo.headline} index={index} facts={facts} />
              </h2>
              <button
                className="chip"
                onClick={() => {
                  navigator.clipboard.writeText(memoText(report)).then(() => setCopied(true));
                }}
              >
                {copied ? "Copied ✓" : "Copy memo with sources"}
              </button>
            </div>
            {report.memo.paragraphs.map((p, i) => (
              <p key={i}>
                <Part part={p} index={index} facts={facts} />
              </p>
            ))}
            {report.memo.watch.length > 0 && (
              <>
                <h3>What to watch</h3>
                <ul>
                  {report.memo.watch.map((p, i) => (
                    <li key={i}>
                      <Part part={p} index={index} facts={facts} />
                    </li>
                  ))}
                </ul>
              </>
            )}
            <div className="grounding small">
              <b>Grounding check:</b> {report.memo.grounding.figures} figures in this memo, each filled in from a source below.{" "}
              {report.memo.grounding.sentencesDropped > 0 ? (
                <details>
                  <summary>{report.memo.grounding.sentencesDropped} AI sentence(s) removed because they contained numbers without a source</summary>
                  <ul>
                    {report.memo.grounding.dropped.map((d, i) => (
                      <li key={i} className="muted">{d}</li>
                    ))}
                  </ul>
                </details>
              ) : (
                <span>No unsourced numbers.</span>
              )}
              <div className="muted">
                Written by {report.memo.writer === "gemini" ? `AI (${report.memo.model})` : "template (AI not configured)"}. Verdict comes from fixed rules, not the AI. Not financial advice.
              </div>
            </div>
          </section>

          <section className="panel">
            <h2>Signals</h2>
            <ul className="flags">
              {report.flags.length === 0 && <li className="muted">No rule fired.</li>}
              {report.flags.map((f) => (
                <li key={f.id} className={`flag ${f.severity}`}>
                  <span className="dot" /> {f.title}{" "}
                  {f.factIds
                    .filter((id) => facts.has(id))
                    .map((id) => (
                      <a key={id} className="fig" href={`#fact-${id}`}>
                        {formatFact(facts.get(id)!)}
                        <sup>{index.get(id)}</sup>
                      </a>
                    ))}
                </li>
              ))}
            </ul>
            <p className="small muted">
              Agent plan ({report.plan.by === "gemini" ? "chosen by AI" : "rule-based"}): {report.plan.tools.join(", ") || "none"}. {report.plan.reason}
            </p>
          </section>

          <section className="panel">
            <h2>Receipts</h2>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Figure</th>
                    <th className="r">Value</th>
                    <th>Source</th>
                  </tr>
                </thead>
                <tbody>
                  {report.facts.map((f, i) => (
                    <tr key={f.id} id={`fact-${f.id}`}>
                      <td className="muted">{i + 1}</td>
                      <td>{f.label}</td>
                      <td className="r mono">{formatFact(f)}</td>
                      <td className="small">
                        <a href={f.sourceUrl} target="_blank" rel="noreferrer">
                          {f.provider}
                        </a>{" "}
                        <span className="muted mono">{f.sourceApi.replace(/^(CoinGecko|Jupiter) GET /, "GET ")}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <details className="raw">
              <summary className="small">Raw API responses ({report.calls.length} calls, CoinGecko {report.cgPlan === "pro" ? "paid" : "Demo"} plan)</summary>
              {report.calls.map((c, i) => (
                <details key={i}>
                  <summary className="small mono">
                    {c.ok ? "✓" : "✕"} {c.api} · {c.status ?? "-"} · {c.ms} ms
                  </summary>
                  <pre>{c.json ? JSON.stringify(c.json, null, 1).slice(0, 20000) : c.error}</pre>
                </details>
              ))}
            </details>
            <p className="small muted">Checked {new Date(report.checkedAt).toLocaleString()} · {shortAddr(report.token.address)}</p>
          </section>
        </div>
      )}

      <footer className="small muted">
        <span>
          Market and token data by{" "}
          <a className="attr" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko</a> · On-chain data from Solana · Test quotes from Jupiter
        </span>
        <span>Research tool, not financial advice. Open source (MIT).</span>
      </footer>
    </main>
  );
}

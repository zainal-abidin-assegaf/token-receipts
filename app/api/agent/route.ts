import { runAgent } from "@/lib/agent";
import { SourceError } from "@/lib/sources";
import type { AgentEvent } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Streams the agent's steps as newline-delimited JSON, then the final report.
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 64);
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: AgentEvent) => controller.enqueue(enc.encode(JSON.stringify(e) + "\n"));
      if (!q) {
        send({ type: "error", message: "Enter a token address or ticker." });
        controller.close();
        return;
      }
      try {
        const report = await runAgent(q, send);
        send({ type: "report", report });
      } catch (e) {
        console.error(e);
        const msg = e instanceof SourceError ? e.message : "Something went wrong while checking this token.";
        send({ type: "error", message: msg });
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
}

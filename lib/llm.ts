import "server-only";

// Google Gemini via REST (free tier works). If GEMINI_API_KEY is empty, the agent
// falls back to rule-based planning and a template memo, so the app still works.

export function llmEnabled() {
  return Boolean(process.env.GEMINI_API_KEY);
}

const DEFAULT_MODELS = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-flash-latest"];

export function modelCandidates(): string[] {
  const m = process.env.GEMINI_MODEL?.trim();
  return m ? [m, ...DEFAULT_MODELS.filter((x) => x !== m)] : DEFAULT_MODELS;
}

export class LlmError extends Error {}

/** Ask Gemini for a JSON object. Tries fallback model ids if one is not available. */
export async function askJson(system: string, user: string): Promise<{ json: unknown; model: string }> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new LlmError("no key");
  const base = process.env.GEMINI_BASE_URL_OVERRIDE || "https://generativelanguage.googleapis.com";
  let lastErr = "";
  for (const model of modelCandidates()) {
    const res = await fetch(`${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { temperature: 0.2, responseMimeType: "application/json", maxOutputTokens: 1500 },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    }).catch((e: Error) => {
      lastErr = e.message;
      return null;
    });
    if (!res) continue;
    if (res.status === 404 || res.status === 400) {
      // Model id not available for this key; try the next one.
      lastErr = `${model}: ${res.status} ${(await res.text().catch(() => "")).slice(0, 160)}`;
      continue;
    }
    if (!res.ok) throw new LlmError(`Gemini ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
    const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    try {
      return { json: JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")), model };
    } catch {
      throw new LlmError(`Gemini returned non-JSON text`);
    }
  }
  throw new LlmError(`No Gemini model worked. Last error: ${lastErr}`);
}

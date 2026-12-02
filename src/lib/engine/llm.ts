import "server-only";
import { z } from "zod";
import { serverEnv } from "../server/env";

/**
 * Groq chat-completions client (OpenAI-compatible endpoint) with JSON output and schema validation.
 * The API key stays on the server. Any failure returns { ok: false } so callers fall back to the
 * deterministic engine and label the result accordingly — the app never pretends an LLM ran.
 */

export const llmConfigured = () => Boolean(serverEnv.groqApiKey);

export const SYSTEM_GUARDRAILS = `You are part of AfterBell, an onchain stock-treasury agent system.
Hard rules:
- Use ONLY the data provided in the user message. Do not invent prices, news, events, filings, figures, or sources.
- If data is missing, stale, or simulated, say so explicitly.
- Never claim certainty about returns. Confidence is your own estimate of analysis quality, not a probability of profit.
- Never recommend bypassing owner approval or risk limits.
- Respond with a single JSON object that matches the requested schema. No markdown.`;

export async function callJson<T>(
  schema: z.ZodType<T>,
  system: string,
  user: string,
  opts: { temperature?: number; maxTokens?: number } = {},
): Promise<{ ok: true; data: T; model: string } | { ok: false; error: string }> {
  if (!serverEnv.groqApiKey) return { ok: false, error: "GROQ_API_KEY not configured" };
  try {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${serverEnv.groqApiKey}` },
      body: JSON.stringify({
        model: serverEnv.groqModel,
        temperature: opts.temperature ?? 0.2,
        max_tokens: opts.maxTokens ?? 1800,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: `${SYSTEM_GUARDRAILS}\n\n${system}` },
          { role: "user", content: user },
        ],
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) return { ok: false, error: `Groq ${res.status}: ${(await res.text()).slice(0, 200)}` };
    const body = (await res.json()) as { choices?: { message?: { content?: string } }[]; model?: string };
    const content = body.choices?.[0]?.message?.content ?? "";
    const parsed = schema.safeParse(JSON.parse(content));
    if (!parsed.success) return { ok: false, error: `LLM output failed validation: ${parsed.error.issues[0]?.message}` };
    return { ok: true, data: parsed.data, model: body.model ?? serverEnv.groqModel };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

// ------------------------------------------------------------------ role schemas

export const ResearcherOutput = z.object({
  summary: z.string().min(1).max(1200),
  observations: z.array(z.string().max(400)).max(8),
  assets: z
    .array(
      z.object({
        symbol: z.string(),
        thesis: z.string().max(500),
        signals: z.array(z.string().max(200)).max(5),
        concerns: z.array(z.string().max(200)).max(5),
      }),
    )
    .max(20),
  confidence: z.number().min(0).max(100),
  confidenceNote: z.string().max(300),
});

export const StrategistOutput = z.object({
  allocations: z.array(z.object({ symbol: z.string(), targetPct: z.number().min(0).max(100), rationale: z.string().max(400) })).max(20),
  reasoning: z.string().max(1200),
  nextAction: z.string().max(300),
});

export const CommentaryOutput = z.object({ commentary: z.string().max(900) });

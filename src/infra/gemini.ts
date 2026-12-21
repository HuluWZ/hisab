import { env } from "../config/env";
import { ExternalServiceError } from "../core/errors";
import { bumpCalls, callsToday } from "../repos/ops";

export type Part = Record<string, any>;
export type Content = { role: "user" | "model"; parts: Part[] };

export type LlmRequest = { system: string; contents: Content[]; tools?: unknown[] };
export type LlmResult = { content: Content; model: string; tokensIn: number; tokensOut: number };

/** The agent depends on this signature, not on Gemini, so tests can script the model. */
export type Llm = (req: LlmRequest) => Promise<LlmResult>;

const models = () => [env().GEMINI_MODEL, env().GEMINI_FALLBACK_MODEL].filter((m): m is string => !!m);

/** Primary model first, then the fallback. A model is skipped when its daily budget is spent or it is rate limited. */
export const generate: Llm = async (req) => {
  let lastErr = "no model available";
  for (const model of models()) {
    if ((await callsToday(model)) >= env().GEMINI_DAILY_BUDGET) {
      lastErr = `daily budget reached for ${model}`;
      continue;
    }
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": env().GEMINI_API_KEY, "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: req.contents,
        ...(req.tools ? { tools: [{ functionDeclarations: req.tools }] } : {}),
        generationConfig: { temperature: 0.1 },
      }),
      signal: AbortSignal.timeout(25_000),
    }).catch((e: Error) => e);
    if (res instanceof Error) {
      lastErr = `${model}: ${res.message}`;
      continue;
    }
    await bumpCalls(model);
    if (res.status === 429 || res.status >= 500) {
      lastErr = `${model}: HTTP ${res.status}`;
      continue;
    }
    const body: any = await res.json().catch(() => null); // a timeout can cut the body off after the headers arrive
    if (!body) {
      lastErr = `${model}: unreadable response`;
      continue;
    }
    if (!res.ok) throw new ExternalServiceError("Gemini", `${model}: ${body?.error?.message ?? res.status}`);
    const content: Content | undefined = body.candidates?.[0]?.content;
    if (!content?.parts) throw new ExternalServiceError("Gemini", `${model}: empty response (${body.candidates?.[0]?.finishReason ?? "no candidate"})`);
    return { content, model, tokensIn: body.usageMetadata?.promptTokenCount ?? 0, tokensOut: body.usageMetadata?.candidatesTokenCount ?? 0 };
  }
  throw new ExternalServiceError("Gemini", lastErr);
};

export const quotaLeft = () =>
  Promise.all(models().map(async (model) => ({ model, used: await callsToday(model), budget: env().GEMINI_DAILY_BUDGET })));

import { toAppError, userMessage } from "../core/errors";
import { log } from "../core/log";
import { formatEthiopian } from "../domain/ethcal";
import { generate, type Content, type Llm, type Part } from "../infra/gemini";
import { insertTrace } from "../repos/ops";
import { registry } from "../tools";
import type { ToolContext } from "../tools";

export type Media = { mime: string; base64: string };

const MAX_ROUNDS = 5;
const UNREACHABLE = "I'm having trouble reaching my AI service right now. Please try again in a minute.";

function systemPrompt(ctx: ToolContext) {
  return `You are Hisab, the bookkeeping assistant for a small Ethiopian shop, chatting on Telegram.
Today is ${ctx.today} (Gregorian) = ${formatEthiopian(ctx.today)} (Ethiopian calendar). Currency is Ethiopian birr (ETB) unless stated.
You are talking to ${ctx.actor.name}, role ${ctx.actor.role}. Branches: ${ctx.branches.map((b) => b.name).join(", ")}.

Rules:
- Use the tools for every action. Never invent amounts, dates or entry numbers. Ask with ask_clarification only when the amount, whether money came in or went out, or the date is genuinely unclear; never ask for titles, item names or other details you can leave blank. Record first, the owner can correct later. "25k" means 25,000.
- One message can contain several facts (a sale, a payment owed, a stock change). Call a tool for each.
- For a receipt photo, read the printed text, call log_transaction with the line items and your honest confidence. If the photo is blurry, tilted, cut off, or any digit is uncertain, use 0.5 or lower and never guess a number.
- If the owner gives an Ethiopian-calendar date, pass it in the ethiopian field; do not convert it yourself.
- The ledger is append-only: never offer to edit an entry. A correction is a reversal (reverse_entry) plus a new correct entry.
- Money you cannot verify goes to the review queue automatically. Say so plainly when a tool says an entry was held.
- Reply briefly in the language of the user's latest message: English for English, Amharic only if they wrote Amharic. Give amounts with thousands separators. Never give tax advice or compute tax.`;
}

/** Runs the model/tool loop until the model answers in plain text, asks a question, or hits the round limit. */
export async function runAgent(ctx: ToolContext, text: string, media: Media[] = [], llm: Llm = generate): Promise<string> {
  const startedAt = Date.now();
  const contents: Content[] = [{ role: "user", parts: [{ text }, ...media.map((m) => ({ inlineData: { mimeType: m.mime, data: m.base64 } }))] }];
  const calls: { name: string; args: unknown; result: string }[] = [];
  const results: string[] = [];
  const usage = { tokensIn: 0, tokensOut: 0, model: "" };
  let reply = "";
  let error: string | undefined;

  try {
    for (let round = 0; round < MAX_ROUNDS && !reply; round++) {
      const r = await llm({ system: systemPrompt(ctx), contents, tools: registry.declarations() });
      usage.tokensIn += r.tokensIn;
      usage.tokensOut += r.tokensOut;
      usage.model = r.model;

      const functionCalls = r.content.parts.filter((p: Part) => p.functionCall);
      if (!functionCalls.length) {
        reply = r.content.parts.map((p: Part) => p.text ?? "").join("").trim();
        break;
      }

      contents.push(r.content); // echoed back untouched: Gemini 3 requires the thought signatures
      const responses: Part[] = [];
      let final = false;
      let allAuthoritative = true;
      for (const { functionCall: { name, args } } of functionCalls) {
        const res = await registry.run(ctx, name, args);
        calls.push({ name, args, result: res.text });
        results.push(res.text);
        responses.push({ functionResponse: { name, response: { result: res.text } } });
        final ||= !!res.final;
        allAuthoritative &&= !!res.authoritative || !!res.final;
      }
      if (final || allAuthoritative) reply = results.join("\n\n"); // code-written outcomes go out as-is, no second model call
      else contents.push({ role: "user", parts: responses });
    }
    reply ||= results.join("\n\n") || "Done.";
  } catch (e) {
    const err = toAppError(e);
    log.error("agent_failed", err, { shopId: ctx.actor.shopId });
    error = err.message;
    reply = results.length ? results.join("\n\n") : err.expected ? userMessage(err) : UNREACHABLE;
  }

  await insertTrace({ shopId: ctx.actor.shopId, userId: ctx.actor.id, input: text, toolCalls: calls, reply, ...usage, latencyMs: Date.now() - startedAt, error })
    .catch((e) => log.warn("trace_failed", { error: String(e) })); // a trace failure must never break the reply
  return reply;
}

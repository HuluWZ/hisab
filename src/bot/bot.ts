import { toAppError, userMessage } from "../core/errors";
import { today } from "../core/clock";
import { log } from "../core/log";
import { parseStatementCsv } from "../domain/statement";
import { download, send } from "../infra/telegram";
import * as people from "../repos/people";
import { claimUpdate, createStatement } from "../repos/ops";
import { runAgent, type Media } from "../agent/agent";
import type { Llm } from "../infra/gemini";
import type { ToolContext } from "../tools";
import { HELP, runCommand } from "./commands";

export async function loadContext(telegramId: number, idemBase: string, hasPhoto: boolean): Promise<ToolContext | null> {
  const actor = await people.findPerson(telegramId);
  if (!actor) return null;
  let calls = 0;
  return { actor, branches: await people.listBranches(actor.shopId), today: today(), hasPhoto, nextIdemKey: () => `${idemBase}:${calls++}` };
}

async function onStart(from: any, chatId: number) {
  if (await people.findPerson(from.id)) return send(chatId, `Welcome back.\n\n${HELP}`);
  const name = [from.first_name, from.last_name].filter(Boolean).join(" ") || "Owner";
  await people.createShopWithOwner(from.id, name);
  return send(chatId, `Your shop is set up and you are the owner.\n\n${HELP}`);
}

/** Turns a Telegram attachment into agent input: a receipt photo becomes media, a CSV becomes a stored statement. */
async function readAttachment(ctx: ToolContext, msg: any): Promise<{ prompt?: string; media?: Media[]; reply?: string }> {
  if (msg.photo?.length) {
    const bytes = await download(msg.photo[msg.photo.length - 1].file_id);
    return { prompt: "Record this receipt.", media: [{ mime: "image/jpeg", base64: bytes.toString("base64") }] };
  }
  if (msg.document?.file_name?.toLowerCase().endsWith(".csv")) {
    if (ctx.actor.role === "manager") return { reply: "Statements are handled by the owner or accountant." };
    const { lines, skipped } = parseStatementCsv((await download(msg.document.file_id)).toString("utf8"));
    await createStatement(ctx.actor.shopId, msg.document.file_name, lines);
    const note = skipped ? `, ${skipped} unreadable rows skipped` : "";
    return { prompt: `I uploaded the statement ${msg.document.file_name} (${lines.length} lines${note}). Reconcile it, then ask me about the leftovers one at a time.` };
  }
  if (msg.voice || msg.audio) return { reply: "Voice notes are not supported yet. Please type or send a photo." };
  return {};
}

async function respond(msg: any, updateId: number, llm?: Llm): Promise<string | undefined> {
  const text: string = msg.text ?? msg.caption ?? "";
  if (text.startsWith("/start")) { await onStart(msg.from, msg.chat.id); return; }

  const ctx = await loadContext(msg.from.id, String(updateId), !!msg.photo);
  if (!ctx) return "Send /start first so I can set up your shop.";
  if (text.startsWith("/")) return runCommand(ctx, text);

  const att = await readAttachment(ctx, msg);
  if (att.reply) return att.reply;
  const prompt = msg.document ? att.prompt : text || att.prompt; // a CSV always gets the reconcile prompt, a photo falls back to it
  return prompt ? runAgent(ctx, prompt, att.media, llm) : undefined;
}

/** Entry point for every Telegram update, from the webhook and from local polling. Never throws. */
export async function handleUpdate(update: any, llm?: Llm): Promise<void> {
  const msg = update.message;
  if (!msg || !(await claimUpdate(update.update_id))) return;
  let reply: string | undefined;
  try {
    reply = await respond(msg, update.update_id, llm);
  } catch (e) {
    const err = toAppError(e);
    if (!err.expected) log.error("update_failed", err, { updateId: update.update_id });
    await send(msg.chat.id, userMessage(err)).catch(() => {});
    return;
  }
  // The work is done at this point. A reply that cannot be delivered (for example a blocked bot) is not a processing error.
  if (reply) await send(msg.chat.id, reply).catch((e) => log.warn("reply_not_delivered", { updateId: update.update_id, error: String(e) }));
}

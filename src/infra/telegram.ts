import { env } from "../config/env";
import { ExternalServiceError } from "../core/errors";

export async function tg(method: string, body: Record<string, unknown>): Promise<any> {
  const res = await fetch(`https://api.telegram.org/bot${env().TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  return res.json();
}

export const send = (chatId: number | string, text: string) => tg("sendMessage", { chat_id: chatId, text: text.slice(0, 4000) });

/** Downloads a Telegram file (photo, CSV) into memory. */
export async function download(fileId: string): Promise<Buffer> {
  const info = await tg("getFile", { file_id: fileId });
  if (!info.ok) throw new ExternalServiceError("Telegram", `getFile failed: ${info.description}`);
  const res = await fetch(`https://api.telegram.org/file/bot${env().TELEGRAM_BOT_TOKEN}/${info.result.file_path}`, { signal: AbortSignal.timeout(20_000) });
  return Buffer.from(await res.arrayBuffer());
}

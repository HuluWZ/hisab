import { handleUpdate } from "../../src/bot/bot";
import { parseUpdate } from "../../src/bot/update";
import { env } from "../../src/config/env";

// Background function: Telegram gets an immediate 202 and the agent can take as long as it needs.
// The secret header (set through setWebhook's secret_token) proves the request came from Telegram.
export default async (req: Request) => {
  if (req.headers.get("x-telegram-bot-api-secret-token") !== env().TELEGRAM_WEBHOOK_SECRET) return new Response("forbidden", { status: 403 });
  const update = parseUpdate(await req.text());
  if (!update) return new Response("bad request", { status: 400 });
  await handleUpdate(update);
};

import { log } from "../core/log";
import { tg } from "../infra/telegram";
import { handleUpdate } from "./bot";

/** Long-polls Telegram and feeds each update to the same handler the webhook uses. A bot has either a webhook or polling, not both. */
export async function startPolling(signal?: AbortSignal): Promise<void> {
  await tg("deleteWebhook", {});
  log.info("polling_started");
  let offset = 0;
  while (!signal?.aborted) {
    const r = await tg("getUpdates", { offset, timeout: 25, allowed_updates: ["message"] }).catch((e) => { log.warn("poll_failed", { error: String(e) }); return null; });
    for (const u of r?.result ?? []) {
      offset = u.update_id + 1;
      void handleUpdate(u);
    }
    if (!r) await new Promise((res) => setTimeout(res, 2000));
  }
}

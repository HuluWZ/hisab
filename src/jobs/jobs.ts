import deadlines from "../../config/deadlines.json" with { type: "json" };
import { today } from "../core/clock";
import { log } from "../core/log";
import { addDays, daysBetween, displayEthiopian } from "../domain/ethcal";
import { nextDue, type Deadline } from "../domain/deadlines";
import { formatBirr } from "../domain/money";
import { exportLedger } from "../infra/sheets";
import { send } from "../infra/telegram";
import * as inventory from "../repos/inventory";
import * as payables from "../repos/payables";
import * as people from "../repos/people";
import { ensureReminder, markSent, remindersBetween } from "../repos/ops";
import { agingText, forecastText, stockStatus, summaryText } from "../services/reports";

const REMINDER_LOOKAHEAD_DAYS = 7;
const PAYMENT_LOOKAHEAD_DAYS = 3;

/** Returns how many owners actually received the message, so a reminder stays pending when nobody did. */
async function notifyOwners(shopId: number, text: string): Promise<number> {
  let delivered = 0;
  for (const id of await people.ownerTelegramIds(shopId)) {
    try { await send(id, text); delivered++; } catch (e) { log.warn("notify_failed", { shopId, error: String(e) }); }
  }
  return delivered;
}

/** One failing shop must not stop the others: each shop's work runs in its own try. */
async function forEachShop<T>(work: (shopId: number) => Promise<T>): Promise<T[]> {
  const out: T[] = [];
  for (const id of await people.realShopIds()) {
    try { out.push(await work(id)); } catch (e) { log.error("job_shop_failed", e, { shopId: id }); }
  }
  return out;
}

/** Deadline reminders 7, 3 and 1 days before, for config deadlines and the owner's own reminders. */
export async function dailyReminders(): Promise<string> {
  const t = today();
  const sent = await forEachShop(async (shopId) => {
    for (const d of deadlines.deadlines) await ensureReminder(shopId, `Tax deadline: ${d.label}`, nextDue(d as Deadline, t));
    let n = 0;
    for (const r of await remindersBetween(shopId, t, addDays(t, REMINDER_LOOKAHEAD_DAYS))) {
      const days = daysBetween(t, r.due_on);
      const due = deadlines.reminder_offsets_days.filter((o) => days <= o && !r.sent_offsets.includes(o));
      if (!due.length) continue;
      const note = r.label.startsWith("Tax deadline") ? "\nPlease confirm the exact date with the Ministry of Revenues. I only remind; I don't calculate tax." : "";
      const delivered = await notifyOwners(shopId, `Reminder: ${r.label} is ${days === 0 ? "today" : `in ${days} day${days === 1 ? "" : "s"}`} (${r.due_on}, ${displayEthiopian(r.due_on)}).${note}`);
      if (!delivered) continue; // try again on the next run
      await markSent(r.id, [...r.sent_offsets, ...due]);
      n++;
    }
    return n;
  });
  return `daily-reminders: ${sent.reduce((a, b) => a + b, 0)} reminders sent`;
}

export async function weeklySummary(): Promise<string> {
  const t = today();
  const delivered = await forEachShop((shopId) => summaryAndAging(shopId, t));
  return `weekly-summary: ${delivered.reduce((a, b) => a + b, 0)} owners notified`;
}

async function summaryAndAging(shopId: number, t: string): Promise<number> {
  const text = `Weekly summary\n${await summaryText({ shopId, branchId: null }, t, 7)}\n${await agingText(shopId, t)}`;
  return notifyOwners(shopId, text);
}

/** Reorder suggestions, supplier payments due within 3 days, and cash shortfall warnings. */
export async function dailyAlerts(): Promise<string> {
  const t = today();
  const counts = await forEachShop(async (shopId) => {
    const lines: string[] = [];
    for (const item of await inventory.listItems(shopId)) {
      const s = await stockStatus(item, null, t);
      if (s.reorder) lines.push(`Reorder "${s.title}": ${s.onHand} left${s.daysLeft !== null ? `, about ${s.daysLeft} days at the current rate, supplier takes ${s.lead_days}` : ""}.`);
    }
    for (const p of await payables.dueBetween(shopId, "payable", t, addDays(t, PAYMENT_LOOKAHEAD_DAYS))) lines.push(`Payment due ${p.due_on}: ${formatBirr(p.open)} to ${p.counterparty}.`);
    const forecast = await forecastText(shopId, t);
    if (forecast.startsWith("Warning")) lines.push(forecast);
    if (!lines.length) return 0;
    return (await notifyOwners(shopId, `Heads up\n${lines.join("\n")}`)) ? lines.length : 0; // count only alerts someone received
  });
  return `daily-alerts: ${counts.reduce((a, b) => a + b, 0)} alerts sent`;
}

export async function nightlySheetsSync(): Promise<string> {
  const out = await forEachShop((shopId) => exportLedger(shopId));
  return `nightly-sheets-sync: ${out.length} shops. ${out[0] ?? ""}`;
}

export const jobs = { "daily-reminders": dailyReminders, "weekly-summary": weeklySummary, "daily-alerts": dailyAlerts, "nightly-sheets-sync": nightlySheetsSync } as const;
export type JobName = keyof typeof jobs;

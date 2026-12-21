import { addDays, displayEthiopian } from "../domain/ethcal";
import { aging, daysOfStock, forecastCash, type Flow } from "../domain/forecast";
import { formatBirr } from "../domain/money";
import * as entries from "../repos/entries";
import * as inventory from "../repos/inventory";
import * as payables from "../repos/payables";
import * as review from "../repos/review";

const STOCK_LOOKBACK_DAYS = 28;

export async function summaryText(scope: entries.Scope, today: string, days: number): Promise<string> {
  const from = addDays(today, -days + 1);
  const [t, top, pending] = await Promise.all([entries.totals(scope, from, today), entries.topSpending(scope, from, today), review.pendingCount(scope.shopId)]);
  const lines = [`Last ${days} days (${from} to ${today}): income ${formatBirr(t.income)}, expenses ${formatBirr(t.expense)}, net ${formatBirr(t.income - t.expense)}.`];
  if (top.length) lines.push(`Top spending: ${top.map((x) => `${x.category} ${formatBirr(x.total)}`).join(", ")}.`);
  if (pending) lines.push(`${pending} entries are waiting in the review queue.`);
  return lines.join("\n");
}

export async function forecastData(shopId: number, today: string) {
  const [balance, history, open] = await Promise.all([
    entries.balance(shopId),
    entries.dailyNet(shopId, addDays(today, -28)),
    payables.listOpen(shopId),
  ]);
  const horizon = addDays(today, 30);
  const scheduled: Flow[] = open
    .filter((p) => p.due_on <= horizon)
    .map((p) => ({ date: p.due_on > today ? p.due_on : addDays(today, 1), amount: (p.direction === "payable" ? -1 : 1) * p.open, label: `${p.direction === "payable" ? "pay" : "receive from"} ${p.counterparty}` }));
  return { balance, ...forecastCash({ today, balance, history: history.map((h) => ({ date: h.date, signed: h.signed })), scheduled }) };
}

export async function forecastText(shopId: number, today: string): Promise<string> {
  const f = await forecastData(shopId, today);
  const end = f.days[f.days.length - 1]!.balance;
  const head = f.shortfall
    ? `Warning: projected shortfall on ${f.shortfall.date} (${displayEthiopian(f.shortfall.date)}): balance ${formatBirr(f.shortfall.balance)}${f.shortfall.because.length ? ` because of ${f.shortfall.because.join(", ")}` : ""}.`
    : `No shortfall expected in the next 30 days; projected balance ${formatBirr(end)}.`;
  return `${head}\nBased on ${f.assumptions}.${f.lowConfidence ? "\nNote: little history, so treat this as a rough guess." : ""}\nTax payments are not included (Hisab only reminds).`;
}

export async function agingBuckets(shopId: number, today: string) {
  const open = await payables.listOpen(shopId);
  const bucket = (d: payables.Direction) => aging(open.filter((p) => p.direction === d).map((p) => ({ id: p.id, counterparty: p.counterparty, due_on: p.due_on, open: p.open })), today);
  return { owe: bucket("payable"), owed: bucket("receivable") };
}

export async function agingText(shopId: number, today: string): Promise<string> {
  const { owe } = await agingBuckets(shopId, today);
  return `You owe: current ${formatBirr(owe.current)}, 1-30 days late ${formatBirr(owe.d1_30)}, 31-60 ${formatBirr(owe.d31_60)}, 60+ ${formatBirr(owe.d60_plus)}.`;
}

export type StockStatus = inventory.StockItem & { onHand: number; daysLeft: number | null; reorder: boolean };

export async function stockStatus(item: inventory.StockItem, branchId: number | null, today: string): Promise<StockStatus> {
  const [onHand, sold] = await Promise.all([inventory.onHand(item.id, branchId), inventory.soldSince(item.id, addDays(today, -STOCK_LOOKBACK_DAYS))]);
  const daysLeft = daysOfStock(onHand, sold);
  return { ...item, onHand, daysLeft, reorder: onHand <= item.reorder_point || (daysLeft !== null && daysLeft < item.lead_days) };
}

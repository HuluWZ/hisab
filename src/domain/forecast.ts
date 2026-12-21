import { addDays, daysBetween } from "./ethcal";

// Simple, explainable projection: recent average daily net plus known payables, receivables and tax deadlines.
// shortcut: not a trained model; upgrade only once there is months of history per shop.

export type Flow = { date: string; amount: number; label: string }; // signed santim
export type Daily = { date: string; signed: number };

export function forecastCash(opts: { today: string; balance: number; history: Daily[]; scheduled: Flow[]; horizonDays?: number; lookbackDays?: number }) {
  const horizon = opts.horizonDays ?? 30;
  const lookback = opts.lookbackDays ?? 28;
  const recent = opts.history.filter((h) => {
    const age = daysBetween(h.date, opts.today);
    return age > 0 && age <= lookback;
  });
  const activeDays = new Set(recent.map((h) => h.date)).size;
  const avgDaily = Math.round(recent.reduce((s, h) => s + h.signed, 0) / lookback);
  const lowConfidence = activeDays < 14; // too little history to trust the average

  const days: { date: string; balance: number; events: string[] }[] = [];
  let balance = opts.balance;
  let shortfall: { date: string; balance: number; because: string[] } | undefined;
  for (let i = 1; i <= horizon; i++) {
    const date = addDays(opts.today, i);
    const events = opts.scheduled.filter((s) => s.date === date);
    balance += avgDaily + events.reduce((s, e) => s + e.amount, 0);
    days.push({ date, balance, events: events.map((e) => e.label) });
    if (balance < 0 && !shortfall) shortfall = { date, balance, because: events.map((e) => e.label) };
  }
  return {
    days,
    shortfall,
    lowConfidence,
    assumptions: `average daily net over the last ${lookback} days (${activeDays} active days), plus ${opts.scheduled.length} known payments and receipts`,
  };
}

export type AgingRow = { id: number; counterparty: string; open: number; due_on: string };

/** Buckets open balances by days overdue. Not-yet-due items are "current". */
export function aging(rows: AgingRow[], today: string) {
  const b = { current: 0, d1_30: 0, d31_60: 0, d60_plus: 0 };
  for (const r of rows) {
    const late = daysBetween(r.due_on, today);
    if (late <= 0) b.current += r.open;
    else if (late <= 30) b.d1_30 += r.open;
    else if (late <= 60) b.d31_60 += r.open;
    else b.d60_plus += r.open;
  }
  return b;
}

/** Days of stock left at the recent sales rate; null if nothing sold. */
export function daysOfStock(onHand: number, soldLast28: number): number | null {
  return soldLast28 > 0 ? Math.floor(onHand / (soldLast28 / 28)) : null;
}

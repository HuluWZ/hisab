import { daysInEthMonth, fromEthiopian, toEthiopian } from "./ethcal";

export type Deadline = { frequency: string; due_ethiopian_day: number; due_ethiopian_month?: number };

/** Next due date (Gregorian ISO) on or after `from`, for a monthly or yearly Ethiopian-calendar deadline. */
export function nextDue(d: Deadline, from: string): string {
  const e = toEthiopian(from);
  if (d.frequency === "monthly") {
    const dueDay = Math.min(d.due_ethiopian_day, daysInEthMonth(e.year, e.month));
    if (e.day <= dueDay) return fromEthiopian({ year: e.year, month: e.month, day: dueDay });
    const [year, month] = e.month === 13 ? [e.year + 1, 1] : [e.year, e.month + 1];
    return fromEthiopian({ year, month, day: Math.min(d.due_ethiopian_day, daysInEthMonth(year, month)) });
  }
  const month = d.due_ethiopian_month!;
  const thisYear = fromEthiopian({ year: e.year, month, day: d.due_ethiopian_day });
  return thisYear >= from ? thisYear : fromEthiopian({ year: e.year + 1, month, day: d.due_ethiopian_day });
}

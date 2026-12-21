import { q } from "../infra/db";

export type Direction = "payable" | "receivable";

export const create = (shopId: number, d: { direction: Direction; counterparty: string; amountSantim: number; dueOn: string; note: string | null }) =>
  q("insert into payables (shop_id, direction, counterparty, amount_santim, due_on, note) values ($1,$2,$3,$4,$5,$6)", [shopId, d.direction, d.counterparty, d.amountSantim, d.dueOn, d.note]);

/** Applies a payment to the oldest open item for that counterparty. Returns null when none is open. */
export async function settleOldest(shopId: number, direction: Direction, counterparty: string, santim: number) {
  const open = (await q<{ id: number; open: number }>(
    `select id, amount_santim - settled_santim open from payables
     where shop_id = $1 and direction = $2 and lower(counterparty) = lower($3) and settled_santim < amount_santim order by due_on limit 1`, [shopId, direction, counterparty]))[0];
  if (!open) return null;
  const applied = Math.min(santim, open.open);
  await q("update payables set settled_santim = settled_santim + $2 where id = $1", [open.id, applied]);
  return { applied, remaining: open.open - applied };
}

export const listOpen = (shopId: number) =>
  q<{ id: number; direction: Direction; counterparty: string; amount_santim: number; settled_santim: number; due_on: string; open: number }>(
    "select id, direction, counterparty, amount_santim, settled_santim, due_on, amount_santim - settled_santim open from payables where shop_id = $1 and settled_santim < amount_santim order by due_on", [shopId]);

export const dueBetween = (shopId: number, direction: Direction, from: string, to: string) =>
  q<{ counterparty: string; open: number; due_on: string }>(
    `select counterparty, amount_santim - settled_santim open, due_on from payables
     where shop_id = $1 and direction = $2 and settled_santim < amount_santim and due_on between $3::date and $4::date order by due_on`, [shopId, direction, from, to]);

import { q } from "../infra/db";

export type StockItem = { id: number; title: string; reorder_point: number; lead_days: number; last_counted: string | null };

export async function upsertItem(shopId: number, title: string): Promise<StockItem> {
  return (await q<StockItem>(
    `insert into stock_items (shop_id, title) values ($1,$2)
     on conflict (shop_id, title) do update set title = excluded.title
     returning id, title, reorder_point, lead_days, last_counted_on last_counted`, [shopId, title.trim()]))[0]!;
}

/** Finds a tracked title by exact name, then by partial name and simple plurals ("atlases" -> "Atlas of Ethiopia"). Ambiguous matches return null. */
export async function findItem(shopId: number, title: string): Promise<StockItem | null> {
  const t = title.trim().toLowerCase();
  const variants = [...new Set([t, t.replace(/es$/, ""), t.replace(/s$/, "")])].filter((v) => v.length >= 3);
  for (const v of variants) {
    const rows = await q<StockItem>(
      "select id, title, reorder_point, lead_days, last_counted_on last_counted from stock_items where shop_id = $1 and (lower(title) = $2 or position($2 in lower(title)) > 0) order by (lower(title) = $2) desc limit 2",
      [shopId, v]);
    if (rows.length === 1 || (rows.length === 2 && rows[0]!.title.toLowerCase() === v)) return rows[0]!;
  }
  return null;
}

export const listItems = (shopId: number) =>
  q<StockItem>("select id, title, reorder_point, lead_days, last_counted_on last_counted from stock_items where shop_id = $1 order by title", [shopId]);

export async function onHand(itemId: number, branchId: number | null = null): Promise<number> {
  return (await q<{ n: number }>("select coalesce(sum(qty), 0) n from stock_moves where item_id = $1 and ($2::int is null or branch_id = $2)", [itemId, branchId]))[0]!.n;
}

export async function soldSince(itemId: number, since: string): Promise<number> {
  return (await q<{ n: number }>("select coalesce(-sum(qty), 0) n from stock_moves where item_id = $1 and qty < 0 and occurred_on > $2::date", [itemId, since]))[0]!.n;
}

export const addMove = (shopId: number, branchId: number, itemId: number, qty: number, date: string) =>
  q("insert into stock_moves (shop_id, branch_id, item_id, qty, occurred_on) values ($1,$2,$3,$4,$5)", [shopId, branchId, itemId, qty, date]);

export const markCounted = (itemId: number, date: string) => q("update stock_items set last_counted_on = $2 where id = $1", [itemId, date]);

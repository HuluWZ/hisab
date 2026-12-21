import { q } from "../infra/db";

export type ReviewPayload = {
  kind: "income" | "expense";
  santim: number;
  orig: { minor: number; currency: string; fx?: { rate: number; source: string } } | null;
  category: string;
  counterparty: string | null;
  note: string | null;
  date: string;
  source: "text" | "receipt";
};

export type ReviewRow = { id: number; branch_id: number; payload: ReviewPayload; reason: string; confidence: number | null; status: string; created_at: string };

export async function enqueue(shopId: number, branchId: number, createdBy: number, payload: ReviewPayload, reason: string, confidence: number): Promise<number> {
  return (await q<{ id: number }>(
    "insert into review_queue (shop_id, branch_id, created_by, payload, reason, confidence) values ($1,$2,$3,$4,$5,$6) returning id",
    [shopId, branchId, createdBy, JSON.stringify(payload), reason, confidence]))[0]!.id;
}

export const findPending = async (shopId: number, id: number) =>
  (await q<ReviewRow>("select id, branch_id, payload, reason, confidence, status, created_at from review_queue where id = $1 and shop_id = $2 and status = 'pending'", [id, shopId]))[0] ?? null;

export const resolve = async (shopId: number, id: number, status: "approved" | "rejected", userId: number) =>
  (await q("update review_queue set status = $3, resolved_by = $4, resolved_at = now() where id = $1 and shop_id = $2 and status = 'pending' returning id", [id, shopId, status, userId])).length > 0;

export const list = (shopId: number, branchId: number | null, limit = 50) =>
  q<ReviewRow>(
    `select id, branch_id, payload, reason, confidence, status, created_at from review_queue
     where shop_id = $1 and ($2::int is null or branch_id = $2) order by (status = 'pending') desc, id desc limit ${limit}`, [shopId, branchId]);

export const pendingCount = async (shopId: number) =>
  (await q<{ n: number }>("select count(*) n from review_queue where shop_id = $1 and status = 'pending'", [shopId]))[0]!.n;

// Learned rules: owner corrections that run before the model.
export const ruleKey = (counterparty?: string | null) => (counterparty ?? "").trim().toLowerCase();

export async function lookupRule(shopId: number, counterparty?: string | null): Promise<string | null> {
  const key = ruleKey(counterparty);
  if (!key) return null;
  return (await q<{ category: string }>("update rules set hits = hits + 1 where shop_id = $1 and counterparty_key = $2 and enabled returning category", [shopId, key]))[0]?.category ?? null;
}

export async function learnRule(shopId: number, counterparty: string | null | undefined, category: string) {
  const key = ruleKey(counterparty);
  if (!key) return;
  await q("insert into rules (shop_id, counterparty_key, category) values ($1,$2,$3) on conflict (shop_id, counterparty_key) do update set category = $3, enabled = true", [shopId, key, category]);
}

export const listRules = (shopId: number) => q("select id, counterparty_key, category, enabled, hits from rules where shop_id = $1 order by id desc", [shopId]);
export const toggleRule = (shopId: number, id: number) => q("update rules set enabled = not enabled where id = $1 and shop_id = $2", [id, shopId]);

import { q } from "../infra/db";

// ---- agent traces ----
export type TraceInput = { shopId: number; userId: number; input: string; toolCalls: unknown[]; reply: string; model: string; tokensIn: number; tokensOut: number; latencyMs: number; error?: string };

export const insertTrace = (t: TraceInput) =>
  q("insert into traces (shop_id, user_id, input, tool_calls, reply, model, tokens_in, tokens_out, latency_ms, error) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
    [t.shopId, t.userId, t.input.slice(0, 2000), JSON.stringify(t.toolCalls), t.reply, t.model, t.tokensIn, t.tokensOut, t.latencyMs, t.error ?? null]);

export const listTraces = (shopId: number, limit = 40) =>
  q("select id, input, tool_calls, reply, model, tokens_in, tokens_out, latency_ms, error, created_at from traces where shop_id = $1 order by id desc limit " + limit, [shopId]);

// ---- reminders ----
export type Reminder = { id: number; label: string; due_on: string; sent_offsets: number[] };

export const ensureReminder = (shopId: number, label: string, dueOn: string) =>
  q("insert into reminders (shop_id, label, due_on) values ($1,$2,$3) on conflict (shop_id, label, due_on) do nothing", [shopId, label, dueOn]);

export const remindersBetween = (shopId: number, from: string, to: string) =>
  q<Reminder>("select id, label, due_on, sent_offsets from reminders where shop_id = $1 and due_on between $2::date and $3::date", [shopId, from, to]);

export const markSent = (id: number, offsets: number[]) => q("update reminders set sent_offsets = $2 where id = $1", [id, offsets]);

export const customReminders = (shopId: number, from: string) =>
  q<{ label: string; due: string; sent_offsets: number[] }>("select label, due_on due, sent_offsets from reminders where shop_id = $1 and label not like 'Tax deadline:%' and due_on >= $2::date order by due_on limit 20", [shopId, from]);

// ---- bank / Telebirr statements ----
export async function createStatement(shopId: number, filename: string, lines: { date: string; amount: number; description: string }[]): Promise<number> {
  const id = (await q<{ id: number }>("insert into statements (shop_id, filename) values ($1,$2) returning id", [shopId, filename]))[0]!.id;
  for (const l of lines) await q("insert into statement_lines (statement_id, occurred_on, amount_santim, description, class) values ($1,$2,$3,$4,'unknown')", [id, l.date, l.amount, l.description]);
  return id;
}

export const latestStatement = async (shopId: number) =>
  (await q<{ id: number; filename: string | null; created_at: string }>("select id, filename, created_at from statements where shop_id = $1 order by id desc limit 1", [shopId]))[0] ?? null;

export const statementLines = (statementId: number) =>
  q<{ id: number; date: string; amount_santim: number; description: string; class: string; matched_entry_id: number | null; note: string | null }>(
    "select id, occurred_on date, amount_santim, description, class, matched_entry_id, note from statement_lines where statement_id = $1 order by id", [statementId]);

export const classifyLine = (id: number, cls: string, entryId: number | null, note: string | null) =>
  q("update statement_lines set class = $2, matched_entry_id = $3, note = $4 where id = $1", [id, cls, entryId, note]);

// ---- Gemini usage (free-tier budget) ----
export const callsToday = async (model: string) => (await q<{ calls: number }>("select calls from llm_usage where day = current_date and model = $1", [model]))[0]?.calls ?? 0;
export const bumpCalls = (model: string) =>
  q("insert into llm_usage (day, model, calls) values (current_date, $1, 1) on conflict (day, model) do update set calls = llm_usage.calls + 1", [model]);

// ---- webhook idempotency ----
/** True the first time an update id is seen; Telegram retries slow webhooks, so repeats must be ignored. */
export const claimUpdate = async (updateId: number) =>
  (await q("insert into processed_updates (update_id) values ($1) on conflict do nothing returning update_id", [updateId])).length > 0;

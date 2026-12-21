// Integration-test harness: a real Postgres (docker compose up -d db), a scripted LLM, and a stubbed Telegram.
// Env is set before any app module loads, so config/env.ts validates exactly like production.
const TEST_DB = process.env.TEST_DATABASE_URL;
if (!TEST_DB) throw new Error("Set TEST_DATABASE_URL in .env (see .env.example) and run `npm run db:up`.");
if (!/_test(\?|$)/.test(TEST_DB)) throw new Error("TEST_DATABASE_URL must point at a database whose name ends in _test; tests reset its schema.");

Object.assign(process.env, {
  DATABASE_URL: TEST_DB,
  TELEGRAM_BOT_TOKEN: "123456:ABCdefGHIjklMNOpqrSTUvwxYZ0123456789",
  TELEGRAM_WEBHOOK_SECRET: "test-webhook-secret-123",
  GEMINI_API_KEY: "test-gemini-key-0123456789",
  SESSION_SECRET: "test-session-secret-0123456789abcdef",
  LOG_SILENT: "1",
});

import { readFileSync } from "node:fs";
import { closeDb, q } from "../src/infra/db";
import type { Llm, LlmResult, Part } from "../src/infra/gemini";
import type { ToolContext } from "../src/tools";
import { loadContext } from "../src/bot/bot";

export { q, closeDb };

export async function resetDb() {
  await q("drop schema public cascade; create schema public;");
  await q(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));
}

export type Seeded = { shopId: number; main: number; bole: number; owner: ToolContext; manager: ToolContext; accountant: ToolContext; ids: { owner: number; manager: number; accountant: number } };

/** One shop, two branches, one user per role. Telegram ids 1001 (owner), 1002 (manager at Bole), 1003 (accountant). */
export async function seedShop(): Promise<Seeded> {
  const shop = (await q<{ id: number }>("insert into shops (name) values ('Test shop') returning id"))[0]!;
  const main = (await q<{ id: number }>("insert into branches (shop_id, name) values ($1,'Main') returning id", [shop.id]))[0]!;
  const bole = (await q<{ id: number }>("insert into branches (shop_id, name) values ($1,'Bole') returning id", [shop.id]))[0]!;
  const user = async (tid: number, name: string, role: string, branch: number | null) =>
    (await q<{ id: number }>("insert into users (shop_id, telegram_id, name, role, branch_id) values ($1,$2,$3,$4,$5) returning id", [shop.id, tid, name, role, branch]))[0]!.id;
  const ids = { owner: await user(1001, "Owner", "owner", null), manager: await user(1002, "Manager", "manager", bole.id), accountant: await user(1003, "Accountant", "accountant", null) };
  const ctx = async (tid: number, base: string) => (await loadContext(tid, base, false))!;
  return { shopId: shop.id, main: main.id, bole: bole.id, ids, owner: await ctx(1001, "o"), manager: await ctx(1002, "m"), accountant: await ctx(1003, "a") };
}

/** A context whose idempotency keys are unique per call, for tests that log many entries. */
let counter = 0;
export const fresh = (ctx: ToolContext, hasPhoto = false): ToolContext => ({ ...ctx, hasPhoto, nextIdemKey: () => `t${++counter}` });

type Step = { call: { name: string; args: Record<string, unknown> } } | { say: string };

/** Plays back model turns in order: either a tool call or a final text answer. */
export function scriptedLlm(steps: Step[]): Llm & { calls: number } {
  const queue = [...steps];
  const llm = Object.assign(async (): Promise<LlmResult> => {
    llm.calls++;
    const step = queue.shift();
    if (!step) throw new Error("scripted LLM ran out of steps");
    const parts: Part[] = "call" in step ? [{ functionCall: step.call }] : [{ text: step.say }];
    return { content: { role: "model", parts }, model: "scripted", tokensIn: 10, tokensOut: 5 };
  }, { calls: 0 });
  return llm;
}

/** Captures Telegram sendMessage calls instead of hitting the network. */
export function captureTelegram() {
  const sent: { chat: number; text: string }[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    if (String(input).includes("api.telegram.org") && String(input).endsWith("/sendMessage")) {
      const b = JSON.parse(String(init?.body));
      sent.push({ chat: b.chat_id, text: b.text });
      return new Response(JSON.stringify({ ok: true }));
    }
    return real(input, init);
  }) as typeof fetch;
  return { sent, restore: () => { globalThis.fetch = real; } };
}

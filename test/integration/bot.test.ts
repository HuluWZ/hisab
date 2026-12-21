import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { captureTelegram, closeDb, q, resetDb, scriptedLlm, seedShop } from "../helpers";
import { handleUpdate } from "../../src/bot/bot";

const tgmock = captureTelegram();
before(async () => { await resetDb(); await seedShop(); });
after(async () => { tgmock.restore(); await closeDb(); });

let updateId = 1000;
const msg = (from: number, text: string, id = ++updateId) => ({ update_id: id, message: { message_id: id, from: { id: from, first_name: "Tester" }, chat: { id: from }, text } });
const lastReply = () => tgmock.sent[tgmock.sent.length - 1]!.text;

test("an unknown user is told to /start, and /start creates a shop with that user as owner", async () => {
  await handleUpdate(msg(5000, "sold a book"));
  assert.match(lastReply(), /Send \/start first/);
  await handleUpdate(msg(5000, "/start"));
  assert.match(lastReply(), /you are the owner/);
  const u = (await q<{ role: string }>("select role from users where telegram_id = 5000"))[0]!;
  assert.equal(u.role, "owner");
});

test("a reply Telegram refuses is not treated as a failure and gets no apology", async () => {
  const real = globalThis.fetch;
  let sends = 0;
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    if (String(input).endsWith("/sendMessage")) { sends++; return new Response(JSON.stringify({ ok: false, description: "Forbidden: bot was blocked by the user" })); }
    return real(input, init);
  }) as typeof fetch;
  try {
    await handleUpdate(msg(5000, "/help"));
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(sends, 1, "one attempt to send the reply, and no second apology message");
});

test("a message goes through the agent: tool call, ledger entry, trace, reply", async () => {
  const llm = scriptedLlm([{ call: { name: "log_transaction", args: { kind: "income", amount: 1800, category: "sales", counterparty: "Walk-in", confidence: 0.95 } } }]);
  await handleUpdate(msg(1001, "sold 3 textbooks 1800 cash"), llm);
  assert.equal(llm.calls, 1); // the outcome is code-written, so no second model call is needed
  const e = (await q<{ amount_santim: number; kind: string }>("select amount_santim, kind from entries where counterparty = 'Walk-in'"))[0]!;
  assert.deepEqual(e, { amount_santim: 180000, kind: "income" });
  const trace = (await q<{ tool_calls: { name: string }[]; model: string }>("select tool_calls, model from traces order by id desc limit 1"))[0]!;
  assert.equal(trace.tool_calls[0]!.name, "log_transaction");
  assert.equal(trace.model, "scripted");
  assert.match(lastReply(), /^Logged #\d+\n\+1,800 ETB · sales\nWalk-in · Main · /); // the tool's own words, not a model paraphrase
});

test("Telegram retrying the same update does not run the agent twice", async () => {
  const llm = scriptedLlm([{ say: "ok" }]);
  const update = msg(1001, "hello", 777001);
  await handleUpdate(update, llm);
  await handleUpdate(update, llm);
  assert.equal(llm.calls, 1);
});

test("a clarification ends the loop and is sent as the reply", async () => {
  const llm = scriptedLlm([{ call: { name: "ask_clarification", args: { question: "How much was it?" } } }]);
  await handleUpdate(msg(1001, "paid the supplier"), llm);
  assert.equal(lastReply(), "How much was it?");
  assert.equal(llm.calls, 1);
});

test("a model outage becomes a friendly reply and a trace with the error", async () => {
  const failing = Object.assign(async () => { throw new Error("upstream down"); }, { calls: 0 });
  await handleUpdate(msg(1001, "sold something"), failing);
  assert.match(lastReply(), /trouble reaching my AI service/);
  assert.equal((await q<{ error: string }>("select error from traces order by id desc limit 1"))[0]!.error, "upstream down");
});

test("commands enforce roles and validate input without calling the model", async () => {
  await handleUpdate(msg(1002, "/addbranch Hidden"));
  assert.equal(lastReply(), "Your role cannot add branches.");
  await handleUpdate(msg(1001, "/approve abc"));
  assert.match(lastReply(), /Usage: \/approve/);
  await handleUpdate(msg(1001, "/adduser 4242 manager Nowhere"));
  assert.match(lastReply(), /needs a branch that exists/);
  await handleUpdate(msg(1001, "/adduser 4242 manager Bole"));
  assert.match(lastReply(), /Added 4242 as manager for Bole/);
});

test("/login issues a one-time code that is stored hashed", async () => {
  await handleUpdate(msg(1001, "/login"));
  const code = /code: (\d{6})/.exec(lastReply())![1]!;
  const stored = (await q<{ code_hash: string }>("select code_hash from login_codes"))[0]!.code_hash;
  assert.notEqual(stored, code);
  assert.equal(stored.length, 64);
});

test("a held entry is reported by the code, so the reply cannot claim it was booked", async () => {
  const llm = scriptedLlm([{ call: { name: "log_transaction", args: { kind: "income", amount: 9_000_000, category: "sales", counterparty: "Whale", confidence: 1 } } }, { say: "Done! Recorded." }]);
  await handleUpdate(msg(1002, "sold a lot 9000000"), llm);
  assert.match(lastReply(), /^Held for review/);
  assert.doesNotMatch(lastReply(), /Done!/);
});

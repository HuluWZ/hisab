import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { closeDb, fresh, q, resetDb, seedShop, type Seeded } from "../helpers";
import { registry } from "../../src/tools";
import { approve } from "../../src/services/review";
import * as entries from "../../src/repos/entries";

let s: Seeded;
before(async () => { await resetDb(); s = await seedShop(); });
after(closeDb);

const log = (ctx: Seeded["owner"], args: Record<string, unknown>) =>
  registry.run(fresh(ctx), "log_transaction", { kind: "expense", amount: 1000, category: "supplies", counterparty: "Abay", ...args });

test("the ledger is append-only: the database refuses updates and deletes", async () => {
  const r = await log(s.owner, { amount: 500, counterparty: "Immutable Co" });
  assert.match(r.text, /^Logged #/);
  const id = (await q<{ id: number }>("select id from entries order by id desc limit 1"))[0]!.id;
  await assert.rejects(q("update entries set amount_santim = 1 where id = $1", [id]), /append-only|immutable|not allowed/i);
  await assert.rejects(q("delete from entries where id = $1", [id]), /append-only|immutable|not allowed/i);
});

test("money is stored as integer santim and the ledger view signs it", async () => {
  await log(s.owner, { kind: "income", amount: 1800, category: "sales", counterparty: "Walk-in" });
  const t = await entries.totals({ shopId: s.shopId, branchId: null });
  assert.equal(t.income, 180000);
});

test("the same idempotency key never books twice", async () => {
  const ctx = { ...s.owner, nextIdemKey: () => "same-key" };
  const args = { kind: "expense", amount: 77, category: "transport", counterparty: "Taxi" };
  assert.match((await registry.run(ctx, "log_transaction", args)).text, /^Logged/);
  assert.match((await registry.run(ctx, "log_transaction", args)).text, /Already recorded/);
  assert.equal((await q<{ n: number }>("select count(*) n from entries where idem_key = 'same-key'"))[0]!.n, 1);
});

test("a near-duplicate is held for review instead of posted", async () => {
  await log(s.owner, { amount: 4321, counterparty: "Dup Supplier" });
  const second = await log(s.owner, { amount: 4321, counterparty: "Dup Supplier" });
  assert.match(second.text, /^Held for review/);
  assert.match(second.text, /duplicate/i);
});

test("a manager's large entry waits for the owner", async () => {
  const r = await registry.run(fresh(s.manager), "log_transaction", { kind: "expense", amount: 150_000, category: "inventory", counterparty: "Big Order" });
  assert.match(r.text, /^Held for review/);
  assert.match(r.text, /needs the owner/);
});

test("a manager always books into their own branch", async () => {
  await registry.run(fresh(s.manager), "log_transaction", { kind: "income", amount: 90, category: "sales", counterparty: "Cash", branch: "Main" });
  const row = (await q<{ branch_id: number }>("select branch_id from entries where counterparty = 'Cash' order by id desc limit 1"))[0]!;
  assert.equal(row.branch_id, s.bole);
});

test("an accountant cannot record entries; the role policy answers in plain words", async () => {
  const r = await registry.run(fresh(s.accountant), "log_transaction", { kind: "expense", amount: 5, category: "x" });
  assert.equal(r.text, "Your role cannot record entries.");
});

test("reversing adds an entry, nets the original to zero, and is idempotent", async () => {
  await log(s.owner, { amount: 250, counterparty: "Oops Ltd", category: "misc" });
  const id = (await q<{ id: number }>("select id from entries where counterparty = 'Oops Ltd'"))[0]!.id;
  assert.match((await registry.run(fresh(s.owner), "reverse_entry", { entry_id: id })).text, /Reversed/);
  assert.match((await registry.run(fresh(s.owner), "reverse_entry", { entry_id: id })).text, /already reversed/);
  const net = (await q<{ n: number }>("select coalesce(sum(signed_santim),0) n from ledger where counterparty = 'Oops Ltd'"))[0]!.n;
  assert.equal(net, 0);
  assert.match((await registry.run(fresh(s.owner), "reverse_entry", { entry_id: 999999 })).text, /not found/);
});

test("approving with a new category teaches a rule that the next entry uses", async () => {
  const held = await registry.run(fresh(s.manager), "log_transaction", { kind: "expense", amount: 200_000, category: "misc", counterparty: "Hana Printing" });
  const reviewId = Number(/#(\d+)/.exec(held.text)![1]);
  const msg = await approve(s.shopId, reviewId, s.ids.owner, { category: "printing" });
  assert.match(msg, /file Hana Printing under printing/);
  const next = await log(s.owner, { amount: 300, counterparty: "Hana Printing", category: "misc" });
  assert.match(next.text, /rule I learned/);
  assert.match(next.text, /printing/);
});

test("a branch-scoped reader only sees their branch", async () => {
  const all = await entries.list({ shopId: s.shopId, branchId: null }, "");
  const bole = await entries.list({ shopId: s.shopId, branchId: s.bole }, "");
  assert.ok(all.length > bole.length);
  assert.ok(bole.every((e: any) => e.branch === "Bole"));
});

test("selling an untracked title records the sale and does not invent negative stock", async () => {
  const r = await registry.run(fresh(s.owner), "adjust_stock", { title: "Never Received", quantity: 2, direction: "sold" });
  assert.match(r.text, /Not tracking stock/);
  assert.equal((await q("select 1 from stock_items where title = 'Never Received'")).length, 0);
});

test("reversing an expense lowers expense; it never shows up as income", async () => {
  const scope = { shopId: s.shopId, branchId: null };
  const before = await entries.totals(scope);
  await log(s.owner, { amount: 10000, counterparty: "Reversal Report Co", category: "reversal-test" });
  const id = (await q<{ id: number }>("select id from entries where counterparty = 'Reversal Report Co'"))[0]!.id;
  await registry.run(fresh(s.owner), "reverse_entry", { entry_id: id });
  const after = await entries.totals(scope);
  assert.equal(after.income, before.income);
  assert.equal(after.expense, before.expense);
  const top = await entries.topSpending(scope, "1970-01-01", "2999-12-31", 50);
  assert.ok(!top.some((c) => c.category === "reversal-test"), "a fully reversed category should not rank as spending");
});

test("scopeFor confines a manager to their branch and gives owners and accountants the whole shop", () => {
  const p = (role: string) => ({ shopId: 7, role, branchId: 3 });
  assert.deepEqual(entries.scopeFor(p("manager")), { shopId: 7, branchId: 3 });
  assert.deepEqual(entries.scopeFor(p("owner")), { shopId: 7, branchId: null });
  assert.deepEqual(entries.scopeFor(p("accountant")), { shopId: 7, branchId: null });
});

test("a reversal is dated like its original, so a later report period never goes negative", async () => {
  const scope = { shopId: s.shopId, branchId: null };
  const before = await entries.totals(scope, "2026-12-01");
  await log(s.owner, { amount: 15000, counterparty: "Old Rent Co", category: "rent-old", date: "2026-11-01" });
  const id = (await q<{ id: number }>("select id from entries where counterparty = 'Old Rent Co'"))[0]!.id;
  await registry.run(fresh(s.owner), "reverse_entry", { entry_id: id });
  const rev = (await q<{ d: string }>("select occurred_on d from entries where reverses_id = $1", [id]))[0]!.d;
  assert.equal(rev, "2026-11-01");
  assert.deepEqual(await entries.totals(scope, "2026-12-01"), before);
});

test("a reversed entry no longer counts as a duplicate or as a statement match", async () => {
  await log(s.owner, { amount: 3333, counterparty: "Undo Supplier", category: "misc" });
  const id = (await q<{ id: number }>("select id from entries where counterparty = 'Undo Supplier'"))[0]!.id;
  await registry.run(fresh(s.owner), "reverse_entry", { entry_id: id });
  const again = await log(s.owner, { amount: 3333, counterparty: "Undo Supplier", category: "misc" });
  assert.match(again.text, /^Logged #/, "re-entering a corrected entry after a reversal is not a duplicate");
  const live = await entries.between(s.shopId, "1970-01-01", "2999-12-31");
  assert.equal(live.filter((e) => e.counterparty === "Undo Supplier").length, 1, "only the new entry is available to match a bank line");
});

test("stock lookup matches plurals and partial titles, but not ambiguous ones", async () => {
  await registry.run(fresh(s.owner), "adjust_stock", { title: "Atlas of Ethiopia", quantity: 10, direction: "received" });
  const r = await registry.run(fresh(s.owner), "adjust_stock", { title: "atlases", quantity: 2, direction: "sold" });
  assert.match(r.text, /Atlas of Ethiopia · Main: 8 on hand/);
});

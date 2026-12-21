import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { closeDb, fresh, q, resetDb, seedShop, type Seeded } from "../helpers";
import { handleApi } from "../../src/http/router";
import { signSession } from "../../src/http/session";
import { sha256 } from "../../src/core/crypto";
import { registry } from "../../src/tools";

let s: Seeded;
before(async () => {
  await resetDb();
  s = await seedShop();
  await registry.run(fresh(s.owner), "log_transaction", { kind: "income", amount: 500, category: "sales", counterparty: "A", branch: "Main" });
  await registry.run(fresh(s.manager), "log_transaction", { kind: "income", amount: 300, category: "sales", counterparty: "B" });
});
after(closeDb);

const call = (method: string, path: string, who?: keyof Seeded["ids"] | "bad", body?: unknown) =>
  handleApi(new Request(`http://x/api${path}`, {
    method,
    headers: { ...(who ? { authorization: `Bearer ${who === "bad" ? "forged.token" : signSession(s.ids[who])}` } : {}), "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));

test("requests without a valid session are rejected with 401", async () => {
  assert.equal((await call("GET", "/entries")).status, 401);
  assert.equal((await call("GET", "/entries", "bad")).status, 401);
});

test("login codes work exactly once and carry the user's identity", async () => {
  await q("insert into login_codes (user_id, code_hash, expires_at) values ($1,$2, now() + interval '10 minutes')", [s.ids.owner, sha256("123456")]);
  const ok = await call("POST", "/login", undefined, { code: "123456" });
  assert.equal(ok.status, 200);
  const { token } = (await ok.json()) as { token: string };
  const me = await handleApi(new Request("http://x/api/me", { headers: { authorization: `Bearer ${token}` } }));
  assert.equal(((await me.json()) as any).user.role, "owner");
  assert.equal((await call("POST", "/login", undefined, { code: "123456" })).status, 401);
});

test("an expired code and a malformed body are refused", async () => {
  await q("insert into login_codes (user_id, code_hash, expires_at) values ($1,$2, now() - interval '1 minute')", [s.ids.owner, sha256("999999")]);
  assert.equal((await call("POST", "/login", undefined, { code: "999999" })).status, 401);
  assert.equal((await call("POST", "/login", undefined, { nope: 1 })).status, 400);
});

test("a manager sees only their branch; the owner sees both", async () => {
  const mine = (await (await call("GET", "/entries", "manager")).json()) as any[];
  const all = (await (await call("GET", "/entries", "owner")).json()) as any[];
  assert.equal(mine.length, 1);
  assert.equal(mine[0].branch, "Bole");
  assert.equal(all.length, 2);
});

test("role policy per route: managers cannot read the forecast or traces, accountants cannot approve", async () => {
  assert.equal((await call("GET", "/forecast", "manager")).status, 403);
  assert.equal((await call("GET", "/traces", "manager")).status, 403);
  assert.equal((await call("POST", "/review/1/approve", "accountant", {})).status, 403);
  assert.equal((await call("GET", "/forecast", "owner")).status, 200);
  assert.equal((await call("GET", "/traces", "accountant")).status, 200);
  assert.equal((await call("POST", "/jobs/daily-alerts", "manager")).status, 403);
});

test("unknown routes and missing items give 404 with a message, not a stack trace", async () => {
  assert.equal((await call("GET", "/nope", "owner")).status, 404);
  const r = await call("POST", "/review/424242/approve", "owner", {});
  assert.equal(r.status, 404);
  assert.match(((await r.json()) as any).error, /not found/i);
  assert.equal((await call("POST", "/jobs/bogus", "owner")).status, 404);
});

test("dashboard payloads have the shape the UI reads", async () => {
  const summary = (await (await call("GET", "/summary", "owner")).json()) as any;
  assert.ok(Array.isArray(summary.daily) && Array.isArray(summary.cats));
  const dl = (await (await call("GET", "/deadlines", "owner")).json()) as any;
  assert.equal(dl.items.length, 4);
  assert.ok(dl.items.every((d: any) => /^\d{4}-\d{2}-\d{2}$/.test(d.due)));
});

test("five wrong codes lock that address out, even for a correct code, and other addresses are unaffected", async () => {
  await q("delete from login_failures");
  const attempt = (code: string, ip: string) =>
    handleApi(new Request("http://x/api/login", { method: "POST", headers: { "content-type": "application/json", "x-nf-client-connection-ip": ip }, body: JSON.stringify({ code }) }));
  for (let i = 0; i < 5; i++) assert.equal((await attempt(`00000${i}`, "203.0.113.9")).status, 401);
  await q("insert into login_codes (user_id, code_hash, expires_at) values ($1,$2, now() + interval '10 minutes')", [s.ids.owner, sha256("424242")]);
  const locked = await attempt("424242", "203.0.113.9");
  assert.equal(locked.status, 429);
  assert.match(((await locked.json()) as any).error, /Too many wrong codes/);
  await attempt("424242", "203.0.113.9"); await attempt("111111", "203.0.113.9");
  const rows = (await q<{ n: number }>("select count(*) n from login_failures where ip = '203.0.113.9'"))[0]!.n;
  assert.equal(rows, 5, "retrying while locked out must not record more attempts, or the lockout never ends");
  assert.equal((await attempt("424242", "198.51.100.7")).status, 200);
});

test("a spoofed x-forwarded-for does not give a guesser a fresh address", async () => {
  await q("delete from login_failures");
  const spoof = (n: number) =>
    handleApi(new Request("http://x/api/login", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `10.0.0.${n}` }, body: JSON.stringify({ code: `99999${n}` }) }));
  for (let i = 0; i < 5; i++) assert.equal((await spoof(i)).status, 401);
  assert.equal((await spoof(6)).status, 429, "rotating x-forwarded-for must not reset the lockout");
});

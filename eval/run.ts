// Runs the labelled demo messages and receipts through the real agent (Gemini + Neon) in a throwaway shop
// and reports accuracy. Usage: npm run eval [-- --only=m01,m02]
import { readFileSync, writeFileSync } from "node:fs";
import { q } from "../src/infra/db";
import { runAgent } from "../src/agent/agent";
import { loadContext } from "../src/bot/bot";
import { today as todayIn } from "../src/core/clock";
import { fromEthiopian, addDays } from "../src/domain/ethcal";

const today = todayIn();
const messages = JSON.parse(readFileSync("demo-data/messages.json", "utf8"));
const receipts = JSON.parse(readFileSync("demo-data/receipts.json", "utf8"));
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Isolated shop per run; the free tier allows ~15 requests/minute, so runs are paced.
const shop = (await q<{ id: number }>("insert into shops (name) values ($1) returning id", [`eval-${Date.now()}`]))[0]!;
await q("insert into branches (shop_id, name) values ($1, 'Main')", [shop.id]);
const runId = Date.now();
const tid = -runId;
await q("insert into users (shop_id, telegram_id, name, role) values ($1,$2,'Eval Owner','owner')", [shop.id, tid]);

type Outcome = { kind: "posted" | "held" | "clarify" | "query" | "reminder" | "summary" | "other"; log?: any; reminder?: any; reply: string };

async function run(text: string, n: number, media: { mime: string; base64: string }[] = []): Promise<Outcome> {
  const ctx = (await loadContext(tid, `eval-${runId}-${n}`, media.length > 0))!; // unique per run: idempotency keys are global
  const reply = await runAgent(ctx, text, media);
  const t = (await q<any>("select tool_calls from traces where shop_id = $1 order by id desc limit 1", [shop.id]))[0];
  const calls: any[] = t?.tool_calls ?? [];
  const log = calls.find((c) => c.name === "log_transaction");
  const base = { log: log?.args, reminder: calls.find((c) => c.name === "set_reminder")?.args, reply };
  if (log) return { kind: String(log.result).startsWith("Logged") ? "posted" : String(log.result).startsWith("Held") ? "held" : "other", ...base };
  if (calls.some((c) => c.name === "ask_clarification")) return { kind: "clarify", ...base };
  if (calls.some((c) => c.name === "set_reminder")) return { kind: "reminder", ...base };
  if (calls.some((c) => c.name === "query_ledger")) return { kind: "query", ...base };
  if (calls.some((c) => c.name === "get_summary")) return { kind: "summary", ...base };
  return { kind: "other", ...base };
}

function judge(exp: any, o: Outcome): { pass: boolean; why: string; categoryOk: boolean | null } {
  const l = o.log;
  const cat = l ? String(l.category ?? "").toLowerCase() === String(exp.category ?? "").toLowerCase() : null;
  if (exp.review) return { pass: o.kind === "held" || o.kind === "clarify", why: `expected review, got ${o.kind}`, categoryOk: cat };
  if (exp.type === "query") return { pass: o.kind === "query", why: `got ${o.kind}`, categoryOk: null };
  if (exp.type === "summary") return { pass: o.kind === "summary", why: `got ${o.kind}`, categoryOk: null };
  if (exp.type === "reminder") {
    const r = o.reminder;
    const due = r?.date ?? (r?.ethiopian ? fromEthiopian(r.ethiopian) : null);
    return { pass: o.kind === "reminder" && due === exp.date, why: `date ${due} vs ${exp.date}`, categoryOk: null };
  }
  if (!l) return { pass: false, why: `no log_transaction (${o.kind})`, categoryOk: null };
  const kindOk = exp.type === "refund" ? true : l.kind === exp.type;
  const amountOk = Math.abs(Number(l.amount) - exp.amount) < 0.01;
  const date = l.date ?? (l.ethiopian ? fromEthiopian(l.ethiopian) : today);
  const expDate = exp.date === "yesterday" ? addDays(today, -1) : exp.date ?? date;
  return { pass: kindOk && amountOk && date === expDate && o.kind !== "other", why: `kind ${l.kind} amount ${l.amount} date ${date}`, categoryOk: cat };
}

const rows: any[] = [];
let n = 0;
for (const m of messages) {
  if (only && !only.includes(m.id)) continue;
  const o = await run(m.text, ++n);
  const j = judge(m.expected, o);
  rows.push({ id: m.id, text: m.text, outcome: o.kind, ...j });
  console.log(`${j.pass ? "PASS" : "FAIL"} ${m.id} ${m.text.slice(0, 42).padEnd(42)} -> ${o.kind}${j.pass ? "" : "  (" + j.why + ")"}`);
  await sleep(9000);
}

for (const r of receipts) {
  if (only && !only.includes(r.id)) continue;
  const bytes = readFileSync(`demo-data/${r.file}`);
  const o = await run("Record this receipt.", ++n, [{ mime: "image/png", base64: bytes.toString("base64") }]);
  const e = r.expected;
  const expectReview = !!e.review;
  const l = o.log;
  const pass = expectReview ? o.kind === "held" || o.kind === "clarify" : !!l && Math.abs(Number(l.amount) - e.total) < 0.01 && (l.counterparty ?? "").toLowerCase().includes(String(e.vendor).toLowerCase().split(" ")[0]);
  const why = l ? `amount ${l.amount} vendor ${l.counterparty}` : o.kind;
  rows.push({ id: r.id, text: `receipt ${r.file}`, outcome: o.kind, pass, why, categoryOk: l ? String(l.category).toLowerCase() === String(e.category).toLowerCase() : null });
  console.log(`${pass ? "PASS" : "FAIL"} ${r.id} receipt${expectReview ? " (should be held)" : ""} -> ${o.kind}${pass ? "" : "  (" + why + ")"}`);
  await sleep(9000);
}

const passed = rows.filter((r) => r.pass).length;
const catRows = rows.filter((r) => r.categoryOk !== null);
console.log(`\nExtraction: ${passed}/${rows.length} correct (${Math.round((100 * passed) / rows.length)}%)`);
console.log(`Category: ${catRows.filter((r) => r.categoryOk).length}/${catRows.length} correct`);
writeFileSync("eval/results.json", JSON.stringify({ ranAt: new Date().toISOString(), passed, total: rows.length, rows }, null, 2));
console.log("details: eval/results.json");
process.exit(0);

// Resets the latest non-eval shop to a clean demo state: clears its data, then re-runs the seed.
// The ledger is append-only, so the trigger is switched off inside one transaction and back on before commit.
// Usage: npm run demo:reset -- --yes
import { spawnSync } from "node:child_process";
import { closeDb, q, tx } from "../src/infra/db";

if (!process.argv.includes("--yes")) {
  console.error("This deletes the demo shop's entries, review items, stock, payables, rules, reminders, statements and traces.\nRe-run with --yes to confirm.");
  process.exit(1);
}

const shop = (await q<{ id: number; name: string }>("select id, name from shops where name not like 'eval-%' order by id desc limit 1"))[0];
if (!shop) { console.error("No shop to reset."); process.exit(1); }

await tx(async (query) => {
  await query("alter table entries disable trigger entries_no_update");
  for (const sql of [
    "delete from statement_lines where statement_id in (select id from statements where shop_id = $1)",
    "delete from statements where shop_id = $1",
    "delete from review_queue where shop_id = $1",
    "delete from stock_moves where shop_id = $1",
    "delete from stock_items where shop_id = $1",
    "delete from payables where shop_id = $1",
    "delete from reminders where shop_id = $1",
    "delete from rules where shop_id = $1",
    "delete from traces where shop_id = $1",
    "delete from login_codes where user_id in (select id from users where shop_id = $1)",
    "delete from entries where shop_id = $1",
  ]) await query(sql, [shop.id]);
  await query("alter table entries enable trigger entries_no_update");
});
await closeDb();
console.log(`Cleared "${shop.name}". Seeding...`);
const seeded = spawnSync("npx", ["tsx", "--env-file=.env", "scripts/seed.ts"], { stdio: "inherit" });
process.exit(seeded.status ?? 1);

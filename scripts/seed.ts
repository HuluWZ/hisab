// Fills the most recent real shop (not an eval shop) with made-up demo history: 27 days of sales and expenses,
// two extra branches, stock, payables. Safe to re-run: every row has a fixed idempotency key.
import { q } from "../src/infra/db";
import { addDays } from "../src/domain/ethcal";

const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Addis_Ababa" });
const shop = (await q<{ id: number }>("select id from shops where name not like 'eval-%' order by id desc limit 1"))[0];
if (!shop) { console.error("No shop yet. Send /start to the bot first, then run this again."); process.exit(1); }

for (const name of ["Bole", "Piassa"]) await q("insert into branches (shop_id, name) values ($1,$2) on conflict do nothing", [shop.id, name]);
const branches = await q<{ id: number; name: string }>("select id, name from branches where shop_id = $1 order by id", [shop.id]);
const owner = (await q<{ id: number }>("select id from users where shop_id = $1 and role = 'owner' limit 1", [shop.id]))[0]!;

const add = (day: number, branch: number, kind: string, birr: number, category: string, counterparty: string | null, key: string) =>
  q(`insert into entries (shop_id, branch_id, created_by, kind, amount_santim, category, counterparty, occurred_on, source, confidence, idem_key)
     values ($1,$2,$3,$4,$5,$6,$7,$8,'text',0.95,$9) on conflict (idem_key) do nothing`, [shop.id, branch, owner.id, kind, birr * 100, category, counterparty, addDays(today, -day), `seed:${key}`]);

const sales = [1800, 2400, 950, 3100, 1250, 2750, 640, 4200, 1900, 2200, 880, 3600, 1500];
for (let d = 1; d <= 27; d++) {
  const b = branches[d % branches.length]!.id;
  await add(d, b, "income", sales[d % sales.length]!, "sales", null, `sale-${d}`);
  if (d % 4 === 0) await add(d, b, "income", sales[(d + 5) % sales.length]! + 300, "sales", null, `sale2-${d}`);
}
await add(20, branches[0]!.id, "expense", 12500, "inventory", "Abay Distributors", "abay-1");
await add(12, branches[0]!.id, "expense", 11800, "inventory", "Abay Distributors", "abay-2");
await add(6, branches[0]!.id, "expense", 13200, "inventory", "Abay Distributors", "abay-3");
await add(24, branches[0]!.id, "expense", 15000, "rent", "Landlord", "rent");
await add(15, branches[0]!.id, "expense", 2340, "utilities", "City Power Office", "power");
await add(9, branches[1]!.id, "expense", 6000, "salaries", "Tigist", "salary");
await add(3, branches[2]!.id, "expense", 780, "supplies", "Merkato Stationery", "supplies");

// title, copies received, copies sold in the last 26 days. Oromay and Atlas end up low, so the reorder alert fires.
const titles: [string, number, number][] = [["Fikir Eske Mekabir", 40, 22], ["Oromay", 25, 21], ["English Grammar in Use", 30, 8], ["Atlas of Ethiopia", 12, 9]];
for (const [title, received, sold] of titles) {
  const it = (await q<{ id: number }>("insert into stock_items (shop_id, title, reorder_point, lead_days, last_counted_on) values ($1,$2,5,7,$3) on conflict (shop_id, title) do update set title = excluded.title returning id", [shop.id, title, addDays(today, -10)]))[0]!;
  if (!(await q("select 1 from stock_moves where item_id = $1 limit 1", [it.id])).length) {
    await q("insert into stock_moves (shop_id, branch_id, item_id, qty, occurred_on) values ($1,$2,$3,$4,$5)", [shop.id, branches[0]!.id, it.id, received, addDays(today, -25)]);
    for (let i = 0; i < sold; i++) await q("insert into stock_moves (shop_id, branch_id, item_id, qty, occurred_on) values ($1,$2,$3,-1,$4)", [shop.id, branches[0]!.id, it.id, addDays(today, -(1 + (i % 26)))]);
  }
}

if (!(await q("select 1 from payables where shop_id = $1 limit 1", [shop.id])).length) {
  await q("insert into payables (shop_id, direction, counterparty, amount_santim, due_on, note) values ($1,'payable','Abay Distributors',3000000,$2,'November order'), ($1,'payable','Selam Paper Trading',1200000,$3,'paper'), ($1,'receivable','Addis Ababa Model School',2500000,$4,'term books')", [shop.id, addDays(today, 2), addDays(today, -35), addDays(today, 9)]);
}
console.log(`Seeded shop ${shop.id}: ${branches.map((b) => b.name).join(", ")}, 4 stock titles, 3 payables.`);
process.exit(0);

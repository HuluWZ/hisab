import { test } from "node:test";
import assert from "node:assert/strict";
import { reconcile } from "./reconcile";
import { forecastCash, aging, daysOfStock } from "./forecast";
import { addDays } from "./ethcal";
import { nextDue } from "./deadlines";

const line = (id: number, date: string, amount: number, description: string) => ({ id, date, amount, description });
const entry = (id: number, date: string, amount: number, counterparty: string | null) => ({ id, date, amount, counterparty });

test("reconcile: match, duplicate, mismatch, missing receipt, unknown", () => {
  const lines = [
    line(1, "2026-12-01", -1250000, "TELEBIRR PAYMENT Abay Distributors"),
    line(2, "2026-12-01", -1250000, "TELEBIRR PAYMENT Abay Distributors"), // exact repeat
    line(3, "2026-12-02", -300000, "CBE transfer Selam Stationery"),
    line(4, "2026-12-03", -80000, "Payment Sheger Paper"),
    line(5, "2026-12-04", 55000, "TRANSFER 4492"),
  ];
  const entries = [entry(10, "2026-12-01", -1250000, "Abay Distributors"), entry(11, "2026-12-02", -250000, "Selam Stationery")];
  const { results, summary } = reconcile(lines, entries, ["Sheger Paper"]);
  assert.deepEqual(results.map((r) => r.class), ["matched", "duplicate", "amount_mismatch", "missing_receipt", "unknown"]);
  assert.equal(results[0]!.entryId, 10);
  assert.equal(summary.matched, 1);
});

test("reconcile: one entry explains only one statement line, and the date window is enforced", () => {
  const entries = [entry(1, "2026-12-01", -500, "X Shop")];
  const out = reconcile([line(1, "2026-12-01", -500, "X Shop"), line(2, "2026-12-02", -500, "X Shop")], entries);
  assert.equal(out.results[1]!.class !== "matched", true);
  const far = reconcile([line(1, "2026-12-20", -500, "X Shop")], entries);
  assert.equal(far.results[0]!.class, "unknown");
});

test("forecast warns before a shortfall and flags thin history", () => {
  const today = "2026-12-01";
  const history = Array.from({ length: 28 }, (_, i) => ({ date: addDays(today, -(i + 1)), signed: -10000 })); // -100 birr/day
  const f = forecastCash({ today, balance: 500000, history, scheduled: [{ date: "2026-12-10", amount: -300000, label: "VAT payment" }] });
  assert.equal(f.lowConfidence, false);
  assert.equal(f.shortfall?.date, "2026-12-22"); // 5,000 - 100/day - 3,000 VAT first goes below zero on day 21
  assert.equal(f.days.length, 30);
  const thin = forecastCash({ today, balance: 1, history: history.slice(0, 3), scheduled: [] });
  assert.equal(thin.lowConfidence, true);
});

test("nextDue: monthly day 30 and yearly Ethiopian deadlines", () => {
  // 2026-12-21 is Tahsas 12, 2019 EC. Tahsas 30 is 2027-01-08.
  assert.equal(nextDue({ frequency: "monthly", due_ethiopian_day: 30 }, "2026-12-21"), "2027-01-08");
  // On the due day itself it is still due today.
  assert.equal(nextDue({ frequency: "monthly", due_ethiopian_day: 30 }, "2027-01-08"), "2027-01-08");
  // Hamle 30, 2019 EC is 2027-08-06 (Hamle 1 is about 8 July).
  assert.equal(nextDue({ frequency: "yearly", due_ethiopian_month: 11, due_ethiopian_day: 30 }, "2026-12-21"), "2027-08-06");
});

test("aging buckets and days of stock", () => {
  const rows = [
    { id: 1, counterparty: "A", open: 100, due_on: "2026-12-20" }, // not due
    { id: 2, counterparty: "B", open: 200, due_on: "2026-11-25" }, // 25 late
    { id: 3, counterparty: "C", open: 300, due_on: "2026-10-20" }, // 61 late
  ];
  assert.deepEqual(aging(rows, "2026-12-20"), { current: 100, d1_30: 200, d31_60: 0, d60_plus: 300 });
  assert.equal(daysOfStock(14, 28), 14);
  assert.equal(daysOfStock(5, 0), null);
});

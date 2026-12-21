import { test } from "node:test";
import assert from "node:assert/strict";
import { verify } from "./verify";

const base = { amountSantim: 1250000, history: [], duplicates: 0, ruleHit: false };

test("clean extraction posts", () => {
  assert.equal(verify({ ...base, modelConfidence: 0.9 }).autoPost, true);
});

test("a foreign-currency receipt compares its items in the receipt's own currency", () => {
  // 10 USD of items, stored as about 1,500 birr: the item total must be compared with 1,000 hundredths of USD, not with the santim.
  const r = verify({ ...base, amountSantim: 150000, itemsBasisMinor: 1000, modelConfidence: 0.9, items: [{ name: "pens", qty: 5, unit_price: 2 }] });
  assert.equal(r.autoPost, true);
  assert.deepEqual(r.flags, []);
});

test("line items that do not add up go to review", () => {
  const r = verify({ ...base, modelConfidence: 0.9, items: [{ name: "novel", qty: 40, unit_price: 250 }] }); // 10,000 vs 12,500
  assert.deepEqual(r.flags, ["items_total_mismatch"]);
  assert.equal(r.autoPost, false);
});

test("a duplicate never auto-posts, even when the model is sure", () => {
  assert.equal(verify({ ...base, modelConfidence: 1, duplicates: 1 }).autoPost, false);
});

test("unusual amount against history is flagged; a learned rule adds confidence", () => {
  const unusual = verify({ ...base, modelConfidence: 0.8, history: [100000, 110000, 90000] });
  assert.ok(unusual.flags.includes("unusual_amount"));
  assert.equal(unusual.autoPost, false);
  assert.equal(verify({ ...base, modelConfidence: 0.7, ruleHit: true }).autoPost, true);
});

test("an unusual amount is held even when the model is fully confident", () => {
  const r = verify({ ...base, modelConfidence: 1, history: [100000, 110000, 90000] });
  assert.equal(r.autoPost, false);
});

test("a small amount is not treated as unusual", () => {
  assert.equal(verify({ ...base, amountSantim: 6000, modelConfidence: 0.9, history: [100000, 110000, 90000] }).autoPost, true);
});

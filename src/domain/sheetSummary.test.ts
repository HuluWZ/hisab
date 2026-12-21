import { test } from "node:test";
import assert from "node:assert/strict";
import { ledgerValues, summaryValues, topExpenseCategories, LAYOUT, type LedgerRow } from "./sheetSummary";

const row = (o: Partial<LedgerRow>): LedgerRow => ({ id: 1, date: "2026-12-20", branch: "Main", kind: "expense", amount: 100000, signed: -100000, currency: "ETB", category: "rent", counterparty: null, note: null, reverses_id: null, ...o });

test("ledger values are numeric in birr and neutralise formula injection", () => {
  const [, r] = ledgerValues([row({ counterparty: "=HYPERLINK(\"http://evil\")", note: "+cmd" })]);
  assert.equal(r![4], 1000);
  assert.equal(r![5], -1000);
  assert.equal(r![8], "'=HYPERLINK(\"http://evil\")");
  assert.equal(r![9], "'+cmd");
});

test("expense categories are ranked by amount and reversals reduce them", () => {
  const rows = [row({ category: "rent", signed: -1500000 }), row({ category: "transport", signed: -35000 }), row({ category: "rent", signed: 1500000, reverses_id: 1 }), row({ category: "supplies", signed: -78000 }), row({ category: "sales", kind: "income", signed: 90000 })];
  assert.deepEqual(topExpenseCategories(rows), ["supplies", "transport"]);
});

test("summary has totals, 14 dated rows ending today, and category formulas on the expected rows", () => {
  const g = summaryValues([row({ category: "rent" })], "2026-12-21");
  assert.equal(g[3]![0], "Income");
  assert.equal(g[5]![1], "=B4-B5");
  const first = g[LAYOUT.daysHeaderRow]!; // first day row, 0-based index = header row
  const last = g[LAYOUT.daysHeaderRow + 13]!;
  assert.equal(first[0], "2026-12-08");
  assert.equal(last[0], "2026-12-21");
  assert.match(String(last[1]), /SUMIFS\(Sheet1!\$F:\$F,Sheet1!\$B:\$B,\$A23,Sheet1!\$D:\$D,"income"\)/);
  assert.equal(g[4]![1], '=-SUMIF(Sheet1!D:D,"expense",Sheet1!F:F)'); // by kind, so a reversed expense reduces expenses instead of adding income
  assert.equal(g[LAYOUT.categoryHeaderRow]![0], "rent");
});

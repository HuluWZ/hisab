import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStatementCsv } from "./statement";

test("parses ISO and D/M/Y dates, signed amounts and quoted descriptions; skips junk rows", () => {
  const csv = `Date,Details,Amount\n2026-12-01,"TELEBIRR, Abay Distributors",-12500.00\n02/12/2026,Customer deposit,"1,800.50"\nnot a row,x,y`;
  const { lines, skipped } = parseStatementCsv(csv);
  assert.deepEqual(lines, [
    { date: "2026-12-01", amount: -1250000, description: "TELEBIRR, Abay Distributors" },
    { date: "2026-12-02", amount: 180050, description: "Customer deposit" },
  ]);
  assert.equal(skipped, 1);
});

test("rejects a CSV without the needed columns", () => {
  assert.throws(() => parseStatementCsv("a,b\n1,2"), /date, amount and description/);
});

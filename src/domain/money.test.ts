import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBirr, formatBirr, convertToSantim } from "./money";

test("parseBirr handles commas, decimals and words", () => {
  assert.equal(parseBirr("12,500"), 1250000);
  assert.equal(parseBirr("1,800.50 birr"), 180050);
  assert.equal(parseBirr("no amount"), null);
});

test("formatBirr", () => {
  assert.equal(formatBirr(1250000), "12,500 ETB");
  assert.equal(formatBirr(180050), "1,800.50 ETB");
  assert.equal(formatBirr(-500), "-5 ETB");
});

test("convertToSantim rounds once: 12.34 USD at 130.55 ETB per USD", () => {
  assert.equal(convertToSantim(1234, 130.55), 161099); // 1234 * 130.55 = 161098.7
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { toEthiopian, fromEthiopian, formatEthiopian, addDays, daysBetween } from "./ethcal";

test("Tahsas 1, 2019 EC is 2026-12-10", () => {
  assert.deepEqual(toEthiopian("2026-12-10"), { year: 2019, month: 4, day: 1 });
  assert.equal(fromEthiopian({ year: 2019, month: 4, day: 1 }), "2026-12-10");
});

test("Ethiopian new year: Meskerem 1, 2019 EC is 2026-09-11", () => {
  assert.equal(fromEthiopian({ year: 2019, month: 1, day: 1 }), "2026-09-11");
});

test("round trip over several years", () => {
  for (let d = 0; d < 3000; d += 37) {
    const iso = addDays("2020-01-01", d);
    assert.equal(fromEthiopian(toEthiopian(iso)), iso);
  }
});

test("format and day math", () => {
  assert.equal(formatEthiopian("2026-12-10"), "Tahsas 1, 2019");
  assert.equal(daysBetween("2026-12-10", "2026-12-17"), 7);
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});

test("Amharic month names and the Gregorian display format", async () => {
  const { formatEthiopian, formatGregorian, ETH_MONTHS_AM } = await import("./ethcal");
  assert.equal(formatEthiopian("2026-12-21", ETH_MONTHS_AM), "ታኅሣሥ 12, 2019");
  assert.equal(formatGregorian("2026-12-21"), "Dec 21, 2026");
  assert.equal((await import("./ethcal")).displayEthiopian("2026-12-21"), "ታኅሣሥ 12, 2019"); // what the owner sees in replies
});

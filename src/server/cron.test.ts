import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cronMatches } from "./cron";
import { SCHEDULES } from "../jobs/schedule";

test("cronMatches evaluates minute, hour and weekday in UTC", () => {
  assert.ok(cronMatches("0 5 * * *", new Date("2026-12-21T05:00:30Z")));
  assert.ok(!cronMatches("0 5 * * *", new Date("2026-12-21T05:01:00Z")));
  assert.ok(cronMatches("0 5 * * 1", new Date("2026-12-21T05:00:00Z"))); // a Monday
  assert.ok(!cronMatches("0 5 * * 1", new Date("2026-12-22T05:00:00Z")));
  assert.throws(() => cronMatches("*/5 * * *", new Date()));
});

test("Docker schedules match the literals Netlify reads", () => {
  for (const [job, expr] of Object.entries(SCHEDULES)) {
    const src = readFileSync(new URL(`../../netlify/functions/${job}.mts`, import.meta.url), "utf8");
    assert.ok(src.includes(`schedule: "${expr}"`), `${job} schedule differs from src/jobs/schedule.ts`);
  }
});

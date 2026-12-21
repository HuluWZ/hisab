import { test } from "node:test";
import assert from "node:assert/strict";
import { parseEnv } from "./env";
import { ConfigError } from "../core/errors";

const valid = {
  DATABASE_URL: "postgres://u:p@localhost:5432/hisab",
  TELEGRAM_BOT_TOKEN: "123456:ABCdefGHIjklMNOpqrSTUvwxYZ0123456789",
  TELEGRAM_WEBHOOK_SECRET: "a-long-enough-secret",
  GEMINI_API_KEY: "k".repeat(30),
  SESSION_SECRET: "s".repeat(40),
};

test("parseEnv fills defaults and leaves Google optional", () => {
  const e = parseEnv(valid);
  assert.equal(e.GEMINI_MODEL, "gemini-3.1-flash-lite");
  assert.equal(e.GEMINI_DAILY_BUDGET, 400);
  assert.equal(e.DB_POOL_MAX, 3);
  assert.equal(e.GOOGLE_REFRESH_TOKEN, undefined);
});

test("parseEnv validates the server settings", () => {
  assert.equal(parseEnv(valid).PORT, 8888);
  assert.equal(parseEnv({ ...valid, TELEGRAM_MODE: "webhook" }).TELEGRAM_MODE, "webhook");
  assert.throws(() => parseEnv({ ...valid, TELEGRAM_MODE: "carrier-pigeon" }), ConfigError);
  assert.throws(() => parseEnv({ ...valid, PORT: "99999" }), ConfigError);
});

test("parseEnv coerces numeric variables", () => {
  assert.equal(parseEnv({ ...valid, GEMINI_DAILY_BUDGET: "50" }).GEMINI_DAILY_BUDGET, 50);
});

test("parseEnv reports every bad variable at once", () => {
  const { DATABASE_URL, SESSION_SECRET, ...rest } = valid;
  void DATABASE_URL; void SESSION_SECRET;
  assert.throws(
    () => parseEnv({ ...rest, TELEGRAM_BOT_TOKEN: "nope" }),
    (e: unknown) => e instanceof ConfigError && /DATABASE_URL/.test(e.message) && /SESSION_SECRET/.test(e.message) && /TELEGRAM_BOT_TOKEN/.test(e.message),
  );
});

test("parseEnv rejects a weak session secret and a non-postgres URL", () => {
  assert.throws(() => parseEnv({ ...valid, SESSION_SECRET: "short" }), ConfigError);
  assert.throws(() => parseEnv({ ...valid, DATABASE_URL: "mysql://x" }), ConfigError);
});

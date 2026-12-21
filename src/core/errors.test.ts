import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { AppError, ForbiddenError, NotFoundError, toAppError, userMessage, ValidationError } from "./errors";

test("expected errors carry their status and are shown to the user", () => {
  assert.equal(new NotFoundError("Entry").status, 404);
  assert.equal(userMessage(new ForbiddenError("reverse entries")), "Your role cannot reverse entries.");
});

test("unexpected errors are hidden behind a generic message", () => {
  const msg = userMessage(new Error('relation "entries" does not exist'));
  assert.doesNotMatch(msg, /relation/);
  assert.equal(toAppError(new Error("boom")).status, 500);
});

test("zod errors become validation errors that name the field", () => {
  const parsed = z.object({ amount: z.number().positive() }).safeParse({ amount: -1 });
  assert.ok(!parsed.success);
  const err = toAppError(parsed.error);
  assert.ok(err instanceof ValidationError);
  assert.match(err.message, /amount/);
});

test("AppError subclasses keep their own name", () => {
  assert.equal(new ValidationError("x").name, "ValidationError");
  assert.ok(new ValidationError("x") instanceof AppError);
});

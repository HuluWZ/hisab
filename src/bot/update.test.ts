import { test } from "node:test";
import assert from "node:assert/strict";
import { parseUpdate } from "./update";

test("a JSON object is accepted", () => {
  assert.deepEqual(parseUpdate('{"update_id":1,"message":{"text":"hi"}}'), { update_id: 1, message: { text: "hi" } });
});

test("bad JSON, null, numbers, strings and arrays are rejected instead of crashing the handler", () => {
  for (const raw of ["", "{not json", "null", "42", '"text"', "[]", "[1,2]"]) assert.equal(parseUpdate(raw), null, raw);
});

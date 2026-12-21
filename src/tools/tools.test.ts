import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { toGemini } from "./schema";
import { ToolRegistry } from "./registry";
import { defineTool, type ToolContext } from "./types";
import { registry } from "./index";

const ctx = (role: "owner" | "manager" | "accountant"): ToolContext => ({
  actor: { id: 1, shopId: 1, name: "T", role, branchId: null }, branches: [{ id: 1, name: "Main" }], today: "2026-12-21", hasPhoto: false, nextIdemKey: () => "k",
});

test("toGemini maps types, enums, optionals and required fields", () => {
  const g = toGemini(z.object({ kind: z.enum(["a", "b"]), n: z.number().int(), note: z.string().optional().describe("free text"), items: z.array(z.object({ x: z.number() })) }));
  assert.equal(g.type, "OBJECT");
  assert.deepEqual(g.required, ["kind", "n", "items"]);
  assert.deepEqual(g.properties!.kind, { type: "STRING", enum: ["a", "b"] });
  assert.equal(g.properties!.n!.type, "INTEGER");
  assert.equal(g.properties!.note!.description, "free text");
  assert.equal(g.properties!.items!.items!.properties!.x!.type, "NUMBER");
});

test("every registered tool produces a Gemini declaration", () => {
  const decls = registry.declarations();
  assert.equal(decls.length, 11);
  for (const d of decls) assert.equal(d.parameters.type, "OBJECT", d.name);
});

test("declarations contain only fields Gemini accepts, with uppercase string types", () => {
  const allowed = new Set(["type", "description", "enum", "properties", "required", "items"]);
  const check = (g: any, where: string) => {
    for (const k of Object.keys(g)) assert.ok(allowed.has(k), `${where}: unsupported key ${k}`);
    assert.match(g.type, /^[A-Z]+$/, `${where}: type must be a single uppercase string`);
    for (const [k, v] of Object.entries(g.properties ?? {})) check(v, `${where}.${k}`);
    if (g.items) check(g.items, `${where}[]`);
  };
  for (const d of registry.declarations()) check(d.parameters, d.name);
});

test("toGemini treats nullable fields as their base type", () => {
  assert.equal(toGemini(z.object({ note: z.string().nullable() })).properties!.note!.type, "STRING");
});

const echo = defineTool({ name: "echo", description: "d", schema: z.object({ n: z.number().positive() }), allow: ["owner"], action: "echo", handler: async (_c, a) => ({ text: `n=${a.n}` }) });
const boom = defineTool({ name: "boom", description: "d", schema: z.object({}), allow: ["owner"], action: "boom", handler: async () => { throw new Error("secret detail"); } });
const reg = new ToolRegistry([echo, boom]);

test("registry enforces the role policy before running the handler", async () => {
  assert.equal((await reg.run(ctx("manager"), "echo", { n: 1 })).text, "Your role cannot echo.");
  assert.equal((await reg.run(ctx("owner"), "echo", { n: 1 })).text, "n=1");
});

test("registry turns bad arguments into a readable message", async () => {
  assert.match((await reg.run(ctx("owner"), "echo", { n: -2 })).text, /n:/);
});

test("registry hides unexpected failures and rejects unknown tools", async () => {
  process.env.LOG_SILENT = "1";
  assert.doesNotMatch((await reg.run(ctx("owner"), "boom", {})).text, /secret detail/);
  assert.match((await reg.run(ctx("owner"), "nope", {})).text, /don't have a tool/);
});

test("registry refuses duplicate names", () => {
  assert.throws(() => new ToolRegistry([echo, echo]));
});

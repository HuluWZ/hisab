import { z } from "zod";
import { fromEthiopian, type EthDate } from "../domain/ethcal";

export type GeminiSchema = { type: string; description?: string; enum?: string[]; properties?: Record<string, GeminiSchema>; required?: string[]; items?: GeminiSchema };

type JsonSchema = { type?: string | string[]; description?: string; enum?: string[]; properties?: Record<string, JsonSchema>; required?: string[]; items?: JsonSchema; anyOf?: JsonSchema[] };

/** Gemini accepts a small OpenAPI subset, so keep only the fields it understands. */
function convert(j: JsonSchema): GeminiSchema {
  if (j.anyOf) {
    const inner = convert(j.anyOf.find((s) => s.type !== "null") ?? {});
    return j.description ? { ...inner, description: j.description } : inner;
  }
  const type = Array.isArray(j.type) ? (j.type.find((t) => t !== "null") ?? "string") : (j.type ?? "string"); // nullable comes as ["string","null"]
  const out: GeminiSchema = { type: type.toUpperCase() };
  if (j.description) out.description = j.description;
  if (j.enum) out.enum = j.enum;
  if (j.properties) {
    out.properties = Object.fromEntries(Object.entries(j.properties).map(([k, v]) => [k, convert(v)]));
    if (j.required?.length) out.required = j.required;
  }
  if (j.items) out.items = convert(j.items);
  return out;
}

/** The tool's zod schema becomes its Gemini function declaration, so the model sees what validates its arguments. */
export const toGemini = (schema: z.ZodType): GeminiSchema => convert(z.toJSONSchema(schema, { io: "input" }) as JsonSchema);

// Reusable fields. A date can arrive as ISO or as an Ethiopian-calendar date that the model must not convert itself.
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD").describe("ISO date YYYY-MM-DD");
export const ethiopianDate = z.object({
  year: z.number().int().describe("e.g. 2019"),
  month: z.number().int().min(1).max(13).describe("1-13"),
  day: z.number().int().min(1).max(30),
}).describe("Ethiopian-calendar date as the user said it");

export const dateFields = { date: isoDate.optional(), ethiopian: ethiopianDate.optional() };

export const resolveDate = (a: { date?: string; ethiopian?: EthDate }, fallback?: string): string | undefined =>
  a.date ?? (a.ethiopian ? fromEthiopian(a.ethiopian) : fallback);

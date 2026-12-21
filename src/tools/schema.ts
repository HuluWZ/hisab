import { z, type ZodTypeAny } from "zod";
import { fromEthiopian, type EthDate } from "../domain/ethcal";

export type GeminiSchema = { type: string; description?: string; enum?: string[]; properties?: Record<string, GeminiSchema>; required?: string[]; items?: GeminiSchema };

/** Converts the subset of zod used by the tools into Gemini's function-declaration schema. */
export function toGemini(schema: ZodTypeAny): GeminiSchema {
  const def = schema._def;
  const described = (g: GeminiSchema): GeminiSchema => (schema.description ? { ...g, description: schema.description } : g);
  switch (def.typeName) {
    case "ZodOptional":
    case "ZodNullable":
    case "ZodDefault": {
      const inner = toGemini(def.innerType);
      return schema.description ? { ...inner, description: schema.description } : inner;
    }
    case "ZodString": return described({ type: "STRING" });
    case "ZodNumber": return described({ type: def.checks.some((c: { kind: string }) => c.kind === "int") ? "INTEGER" : "NUMBER" });
    case "ZodEnum": return described({ type: "STRING", enum: def.values });
    case "ZodArray": return described({ type: "ARRAY", items: toGemini(def.type) });
    case "ZodObject": {
      const shape: Record<string, ZodTypeAny> = def.shape();
      const required = Object.keys(shape).filter((k) => !shape[k]!.isOptional());
      return described({
        type: "OBJECT",
        properties: Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, toGemini(v)])),
        ...(required.length ? { required } : {}),
      });
    }
    default: throw new Error(`toGemini: unsupported zod type ${def.typeName}`);
  }
}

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

import { z } from "zod";
import { ConfigError } from "../core/errors";

const schema = z.object({
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "must be a postgres:// connection string"),
  DB_POOL_MAX: z.coerce.number().int().positive().default(3),

  TELEGRAM_BOT_TOKEN: z.string().regex(/^\d+:[\w-]{30,}$/, "must look like 123456:ABC..."),
  TELEGRAM_WEBHOOK_SECRET: z.string().min(16),

  GEMINI_API_KEY: z.string().min(20),
  GEMINI_MODEL: z.string().min(1).default("gemini-3.1-flash-lite"),
  GEMINI_FALLBACK_MODEL: z.string().min(1).optional(),
  GEMINI_DAILY_BUDGET: z.coerce.number().int().positive().default(400),

  SESSION_SECRET: z.string().min(32),

  PORT: z.coerce.number().int().min(1).max(65535).default(8888),
  TELEGRAM_MODE: z.enum(["polling", "webhook"]).default("polling"), // Docker server only: polling for local use, webhook behind a public URL
  LOG_SILENT: z.enum(["0", "1"]).default("0"),

  // Google Sheets export is optional: the agent says it is not connected when these are absent.
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z.string().url().optional(),
  GOOGLE_REFRESH_TOKEN: z.string().optional(),
});

export type Env = z.infer<typeof schema>;

/** Throws one ConfigError listing every bad variable, so a deploy fails at startup rather than mid-request. */
export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const parsed = schema.safeParse(source);
  if (parsed.success) return parsed.data;
  const lines = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
  throw new ConfigError(`Invalid environment:\n${lines.join("\n")}`);
}

let cached: Env | undefined;
export const env = (): Env => (cached ??= parseEnv(process.env));

import { toAppError } from "./errors";

type Fields = Record<string, unknown>;

function emit(level: "info" | "warn" | "error", event: string, fields: Fields) {
  if (process.env.LOG_SILENT === "1") return;
  const line = JSON.stringify({ level, event, at: new Date().toISOString(), ...fields });
  (level === "error" ? console.error : console.log)(line);
}

export const log = {
  info: (event: string, fields: Fields = {}) => emit("info", event, fields),
  warn: (event: string, fields: Fields = {}) => emit("warn", event, fields),
  error: (event: string, err: unknown, fields: Fields = {}) => emit("error", event, { ...fields, error: toAppError(err).message }),
};

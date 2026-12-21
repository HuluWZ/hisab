/** Parses a webhook body into a Telegram update. Anything that is not a JSON object (bad JSON, `null`, a number, an array) gives null. */
export function parseUpdate(raw: string): Record<string, any> | null {
  try {
    const v = JSON.parse(raw);
    return typeof v === "object" && v !== null && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

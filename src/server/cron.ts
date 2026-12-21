/** Minimal 5-field cron matcher (minute hour day-of-month month day-of-week) supporting `*`, numbers and comma lists, evaluated in UTC. */
function fieldMatches(field: string, value: number): boolean {
  return field === "*" || field.split(",").some((part) => Number(part) === value);
}

export function cronMatches(expr: string, at: Date): boolean {
  const f = expr.trim().split(/\s+/);
  if (f.length !== 5) throw new Error(`unsupported cron expression: ${expr}`);
  const [minute, hour, dom, month, dow] = f as [string, string, string, string, string];
  return (
    fieldMatches(minute, at.getUTCMinutes()) &&
    fieldMatches(hour, at.getUTCHours()) &&
    fieldMatches(dom, at.getUTCDate()) &&
    fieldMatches(month, at.getUTCMonth() + 1) &&
    fieldMatches(dow, at.getUTCDay())
  );
}

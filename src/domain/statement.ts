// Parses a Telebirr / bank statement CSV with a header row containing date, amount and description columns.
// shortcut: simple comma split with optional quotes; upgrade to a CSV library if real exports use embedded newlines.

export type ParsedLine = { date: string; amount: number; description: string }; // amount: signed santim

const splitRow = (row: string) => [...row.matchAll(/"([^"]*)"|([^,]+)|(?<=,)(?=,)/g)].map((m) => (m[1] ?? m[2] ?? "").trim());

function toIso(s: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/); // D/M/YYYY
  return m ? `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}` : null;
}

export function parseStatementCsv(csv: string): { lines: ParsedLine[]; skipped: number } {
  const rows = csv.split(/\r?\n/).filter((r) => r.trim());
  const head = splitRow(rows[0] ?? "").map((h) => h.toLowerCase());
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const di = col(/date/), ai = col(/amount/), ni = col(/desc|detail|narrat|particular/);
  if (di < 0 || ai < 0 || ni < 0) throw new Error("CSV needs date, amount and description columns");
  const lines: ParsedLine[] = [];
  let skipped = 0;
  for (const row of rows.slice(1)) {
    const c = splitRow(row);
    const date = toIso(c[di] ?? "");
    const num = parseFloat((c[ai] ?? "").replace(/,/g, ""));
    if (!date || Number.isNaN(num)) { skipped++; continue; }
    lines.push({ date, amount: Math.round(num * 100), description: c[ni] ?? "" });
  }
  return { lines, skipped };
}

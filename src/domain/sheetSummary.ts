import { addDays } from "./ethcal";

export type LedgerRow = { id: number; date: string; branch: string; kind: string; amount: number; signed: number; currency: string; category: string; counterparty: string | null; note: string | null; reverses_id: number | null };

export const LEDGER_HEADER = ["id", "date", "branch", "kind", "amount (ETB)", "signed (ETB)", "currency", "category", "counterparty", "note", "reverses"];
export const DAYS = 14;
export const MAX_CATEGORIES = 8;
export const LAYOUT = { daysHeaderRow: 9, categoryHeaderRow: 26 } as const; // 1-based sheet rows

/** Text that starts with = + - @ would run as a formula when the sheet interprets input, so it is stored as text. */
const safe = (v: string | null) => (v && /^[=+\-@]/.test(v) ? `'${v}` : v ?? "");

export const ledgerValues = (rows: LedgerRow[]): (string | number)[][] => [
  LEDGER_HEADER,
  ...rows.map((r) => [r.id, r.date, safe(r.branch), r.kind, r.amount / 100, r.signed / 100, r.currency, safe(r.category), safe(r.counterparty), safe(r.note), r.reverses_id ?? ""]),
];

/** Expense categories ranked by amount spent, so the pie chart shows what matters. */
export function topExpenseCategories(rows: LedgerRow[], limit = MAX_CATEGORIES): string[] {
  const spent = new Map<string, number>();
  for (const r of rows) if (r.kind === "expense") spent.set(r.category, (spent.get(r.category) ?? 0) - r.signed); // a reversal has the opposite sign, so it nets out
  return [...spent.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([k]) => k);
}

/** The Summary tab: live formulas over Sheet1, so numbers stay correct if someone edits the ledger tab. */
export function summaryValues(rows: LedgerRow[], today: string): (string | number)[][] {
  const grid: (string | number)[][] = Array.from({ length: LAYOUT.categoryHeaderRow + MAX_CATEGORIES }, () => []);
  const set = (row: number, values: (string | number)[]) => { grid[row - 1] = values; };

  set(1, ["Hisab summary"]);
  set(2, [`Updated ${today}`]);
  set(4, ["Income", "=SUMIF(Sheet1!D:D,\"income\",Sheet1!F:F)"]);
  set(5, ["Expenses", "=-SUMIF(Sheet1!D:D,\"expense\",Sheet1!F:F)"]);
  set(6, ["Net", "=B4-B5"]);
  set(7, ["Margin", "=IF(B4=0,0,B6/B4)"]);

  set(LAYOUT.daysHeaderRow, ["Date", "Income", "Expenses", "Net"]);
  for (let i = 0; i < DAYS; i++) {
    const r = LAYOUT.daysHeaderRow + 1 + i;
    set(r, [addDays(today, -(DAYS - 1) + i), `=SUMIFS(Sheet1!$F:$F,Sheet1!$B:$B,$A${r},Sheet1!$D:$D,"income")`, `=-SUMIFS(Sheet1!$F:$F,Sheet1!$B:$B,$A${r},Sheet1!$D:$D,"expense")`, `=B${r}-C${r}`]);
  }

  set(LAYOUT.categoryHeaderRow, ["Category", "Spent"]);
  topExpenseCategories(rows).forEach((c, i) => {
    const r = LAYOUT.categoryHeaderRow + 1 + i;
    set(r, [safe(c), `=-SUMIFS(Sheet1!$F:$F,Sheet1!$H:$H,$A${r},Sheet1!$D:$D,"expense")`]);
  });
  return grid;
}

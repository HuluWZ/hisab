import { daysBetween } from "./ethcal";

// Deterministic statement matching. The model never decides a match; it only phrases the questions.

export type StmtLine = { id: number; date: string; amount: number; description: string }; // amount: signed santim, + = money in
export type LedgerRow = { id: number; date: string; amount: number; counterparty: string | null }; // signed santim
export type LineClass = "matched" | "missing_receipt" | "duplicate" | "amount_mismatch" | "unknown";
export type LineResult = { line: StmtLine; class: LineClass; entryId?: number; note?: string };

const tokens = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9ሀ-፿]+/).filter((t) => t.length > 2));

function overlap(a: string, b: string | null): number {
  if (!b) return 0;
  const A = tokens(a);
  let n = 0;
  for (const t of tokens(b)) if (A.has(t)) n++;
  return n;
}

export function reconcile(lines: StmtLine[], entries: LedgerRow[], knownNames: string[] = [], windowDays = 3) {
  const used = new Set<number>(); // each ledger entry can explain at most one statement line
  const seen = new Map<string, number>();
  const results: LineResult[] = [];

  for (const line of lines) {
    const key = `${line.date}|${line.amount}|${line.description.trim().toLowerCase()}`;
    if (seen.has(key)) {
      results.push({ line, class: "duplicate", note: `same as statement line ${seen.get(key)}` });
      continue;
    }
    seen.set(key, line.id);

    // 1. exact amount inside the date window; prefer the closest date and the best name overlap
    let best: LedgerRow | undefined;
    let bestScore = -Infinity;
    for (const e of entries) {
      if (used.has(e.id) || e.amount !== line.amount) continue;
      const gap = Math.abs(daysBetween(e.date, line.date));
      if (gap > windowDays) continue;
      const score = 10 - gap + overlap(line.description, e.counterparty) * 3;
      if (score > bestScore) [best, bestScore] = [e, score];
    }
    if (best) {
      used.add(best.id);
      results.push({ line, class: "matched", entryId: best.id });
      continue;
    }

    // 2. same direction and counterparty, close date, different amount
    const near = entries.find(
      (e) =>
        !used.has(e.id) &&
        Math.sign(e.amount) === Math.sign(line.amount) &&
        Math.abs(daysBetween(e.date, line.date)) <= windowDays &&
        overlap(line.description, e.counterparty) > 0,
    );
    if (near) {
      used.add(near.id);
      results.push({ line, class: "amount_mismatch", entryId: near.id, note: `statement ${line.amount} vs ledger ${near.amount} (santim)` });
      continue;
    }

    // 3. nothing in the ledger: a known name means a receipt is probably missing, otherwise it is unknown
    const known = knownNames.some((n) => overlap(line.description, n) > 0);
    results.push({ line, class: known ? "missing_receipt" : "unknown" });
  }

  const summary: Record<LineClass, number> = { matched: 0, missing_receipt: 0, duplicate: 0, amount_mismatch: 0, unknown: 0 };
  for (const r of results) summary[r.class]++;
  return { results, summary };
}

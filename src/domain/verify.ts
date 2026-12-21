// Second step on every extraction: recompute, compare with history, check duplicates.
// A disagreement lowers confidence, and low confidence sends the entry to the review queue.

export type Item = { name: string; qty: number; unit_price: number }; // unit_price in major units (birr)

export type VerifyInput = {
  amountSantim: number;
  items?: Item[];
  itemsBasisMinor?: number; // the amount in the receipt's own currency (hundredths), when that differs from amountSantim
  modelConfidence?: number;
  history: number[]; // earlier amounts (santim) for the same counterparty
  duplicates: number; // near-identical entries already in the ledger
  ruleHit: boolean; // a learned rule decided the category
};

export const POST_THRESHOLD = 0.75;

export function verify(i: VerifyInput): { confidence: number; flags: string[]; autoPost: boolean } {
  const flags: string[] = [];
  let c = i.modelConfidence ?? 0.8;

  if (i.items?.length) {
    const basis = i.itemsBasisMinor ?? i.amountSantim; // line items are in the receipt's own currency, not converted santim
    const total = i.items.reduce((s, it) => s + Math.round(it.qty * it.unit_price * 100), 0);
    if (Math.abs(total - basis) > Math.max(100, basis * 0.01)) {
      flags.push("items_total_mismatch");
      c -= 0.35;
    }
  }
  if (i.history.length >= 3) {
    const mean = i.history.reduce((s, x) => s + x, 0) / i.history.length;
    if (i.amountSantim > mean * 3) { // small amounts are low risk; only unusually large ones need a second look
      flags.push("unusual_amount");
      c -= 0.3; // enough that even a fully confident model (1.0) lands below POST_THRESHOLD
    }
  }
  if (i.duplicates > 0) {
    flags.push("possible_duplicate");
    c -= 0.5;
  }
  if (i.ruleHit) c += 0.1;

  const confidence = Math.max(0, Math.min(1, Number(c.toFixed(3))));
  return { confidence, flags, autoPost: confidence >= POST_THRESHOLD && !flags.includes("possible_duplicate") };
}

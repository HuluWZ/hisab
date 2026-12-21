import { addDays } from "../domain/ethcal";
import { convertToSantim } from "../domain/money";
import { verify, type Item } from "../domain/verify";
import { etbPer } from "../infra/fx";
import * as entries from "../repos/entries";
import * as review from "../repos/review";
import type { Person } from "../repos/people";

/** Above this (100,000 birr) only the owner may post directly; anyone else's entry waits for approval. */
export const LARGE_ENTRY_SANTIM = 10_000_000;
const DUPLICATE_WINDOW_DAYS = 2;

export type EntryDraft = {
  kind: entries.EntryKind;
  amount: number; // major units of `currency`
  currency: string;
  fxRate?: number;
  category: string;
  counterparty: string | null;
  note: string | null;
  date: string;
  branchId: number;
  items?: Item[];
  modelConfidence?: number;
  hasPhoto: boolean;
};

export type Outcome =
  | { outcome: "posted"; entryId: number; santim: number; category: string; ruleApplied: boolean }
  | { outcome: "already_recorded" }
  | { outcome: "held"; reviewId: number; santim: number; category: string; flags: string[]; confidence: number };

/** Posts the entry to the ledger when the verifier is satisfied, otherwise holds it in the review queue. */
export async function postOrHold(actor: Person, d: EntryDraft, idemKey: string): Promise<Outcome> {
  if (await entries.idemKeyUsed(idemKey)) return { outcome: "already_recorded" }; // a redelivered call must not be mistaken for a duplicate purchase
  const minor = Math.round(d.amount * 100);
  const foreign = d.currency.toUpperCase() !== "ETB";
  const fx = foreign ? (d.fxRate ? { rate: d.fxRate, source: "owner override" } : await etbPer(d.currency)) : undefined;
  const santim = fx ? convertToSantim(minor, fx.rate) : minor;

  const ruleCategory = await review.lookupRule(actor.shopId, d.counterparty);
  const category = ruleCategory ?? d.category;

  const [history, duplicates] = await Promise.all([
    entries.typicalAmounts(actor.shopId, { counterparty: d.counterparty, kind: d.kind, category }),
    entries.countNearDuplicates(actor.shopId, { kind: d.kind, amountSantim: santim, counterparty: d.counterparty }, { from: addDays(d.date, -DUPLICATE_WINDOW_DAYS), to: addDays(d.date, DUPLICATE_WINDOW_DAYS) }),
  ]);
  const verdict = verify({ amountSantim: santim, itemsBasisMinor: minor, items: d.items, modelConfidence: d.modelConfidence, history, duplicates, ruleHit: !!ruleCategory });
  const needsOwner = actor.role !== "owner" && santim >= LARGE_ENTRY_SANTIM;

  if (!verdict.autoPost || needsOwner) {
    const flags = [...verdict.flags, ...(needsOwner ? ["large_entry_needs_owner"] : [])];
    const reviewId = await review.enqueue(
      actor.shopId, d.branchId, actor.id,
      { kind: d.kind, santim, orig: fx ? { minor, currency: d.currency.toUpperCase(), fx } : null, category, counterparty: d.counterparty, note: d.note, date: d.date, source: d.hasPhoto ? "receipt" : "text" },
      flags.join(", ") || "low_confidence", verdict.confidence,
    );
    return { outcome: "held", reviewId, santim, category, flags, confidence: verdict.confidence };
  }

  const entryId = await entries.insertEntry({
    shopId: actor.shopId, branchId: d.branchId, createdBy: actor.id, kind: d.kind, amountSantim: santim,
    origMinor: fx ? minor : null, origCurrency: d.currency.toUpperCase(), fxRate: fx?.rate, fxSource: fx?.source,
    category, counterparty: d.counterparty, note: d.note, occurredOn: d.date, source: d.hasPhoto ? "receipt" : "text",
    confidence: verdict.confidence, idemKey,
  });
  return entryId === null ? { outcome: "already_recorded" } : { outcome: "posted", entryId, santim, category, ruleApplied: !!ruleCategory };
}

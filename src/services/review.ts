import { NotFoundError } from "../core/errors";
import * as entries from "../repos/entries";
import * as review from "../repos/review";

export type Edits = { category?: string; amount?: number; counterparty?: string };

/** Approves a queued entry, optionally with corrections. A corrected category becomes a rule for that counterparty. */
export async function approve(shopId: number, id: number, userId: number, edits: Edits = {}): Promise<string> {
  const item = await review.findPending(shopId, id);
  if (!item) throw new NotFoundError(`Pending item #${id}`);
  const p = item.payload;
  const category = edits.category ?? p.category;
  const counterparty = edits.counterparty ?? p.counterparty;

  const entryId = await entries.insertEntry({
    shopId, branchId: item.branch_id, createdBy: userId, kind: p.kind, amountSantim: edits.amount ? Math.round(edits.amount * 100) : p.santim,
    origMinor: p.orig?.minor ?? null, origCurrency: p.orig?.currency ?? "ETB", fxRate: p.orig?.fx?.rate ?? null, fxSource: p.orig?.fx?.source ?? null,
    category, counterparty, note: p.note, occurredOn: p.date, source: "review", confidence: 1, idemKey: `review:${id}`,
  });
  await review.resolve(shopId, id, "approved", userId);

  const learned = category !== p.category && !!counterparty;
  if (learned) await review.learnRule(shopId, counterparty, category);
  return `Approved #${id}${entryId ? ` as entry #${entryId}` : ""}.${learned ? ` I'll file ${counterparty} under ${category} from now on.` : ""}`;
}

export async function reject(shopId: number, id: number, userId: number): Promise<string> {
  if (!(await review.resolve(shopId, id, "rejected", userId))) throw new NotFoundError(`Pending item #${id}`);
  return `Rejected #${id}. Nothing was added to the books.`;
}

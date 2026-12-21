import { z } from "zod";
import { NotFoundError } from "../core/errors";
import * as entries from "../repos/entries";
import { defineTool } from "./types";

export const reverseEntry = defineTool({
  name: "reverse_entry",
  description: "Undo a posted ledger entry by adding a reversing entry. The original stays in the audit trail.",
  schema: z.object({ entry_id: z.number().int().describe("entry number, e.g. 12") }),
  allow: ["owner"],
  action: "reverse entries",
  reportsFacts: true,
  async handler(ctx, { entry_id }) {
    const e = await entries.findPosted(ctx.actor.shopId, entry_id);
    if (!e) throw new NotFoundError(`Posted entry #${entry_id}`);
    const id = await entries.insertEntry({
      shopId: e.shop_id, branchId: e.branch_id, createdBy: ctx.actor.id, kind: e.kind, amountSantim: e.amount_santim, origCurrency: e.orig_currency,
      category: e.category, counterparty: e.counterparty, note: `reversal of #${entry_id}`, occurredOn: e.occurred_on, source: "system", // dated like the original, so any report period nets to zero
      confidence: null, reversesId: entry_id, idemKey: `rev:${entry_id}`,
    });
    return { text: id ? `Reversed #${entry_id}\nAdded reversing entry #${id}; the original stays in the audit trail.` : `#${entry_id} was already reversed.` };
  },
});

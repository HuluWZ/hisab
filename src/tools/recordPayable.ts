import { z } from "zod";
import { displayEthiopian } from "../domain/ethcal";
import { formatBirr } from "../domain/money";
import * as payables from "../repos/payables";
import { isoDate } from "./schema";
import { defineTool } from "./types";

export const recordPayable = defineTool({
  name: "record_payable",
  description: "Record money the shop owes a supplier, or that a customer owes the shop, or settle part of an existing one.",
  schema: z.object({
    action: z.enum(["create", "settle"]).default("create"),
    direction: z.enum(["payable", "receivable"]).describe("payable = shop owes; receivable = owed to the shop"),
    counterparty: z.string().min(1).describe("supplier or customer name"),
    amount: z.number().positive().describe("amount in birr"),
    due_date: isoDate.optional(),
    note: z.string().optional(),
  }),
  allow: ["owner"],
  action: "record payables",
  reportsFacts: true,
  async handler(ctx, a) {
    const santim = Math.round(a.amount * 100);
    if (a.action === "create") {
      if (!a.due_date) return { text: "When is it due? I need a due date.", final: true };
      await payables.create(ctx.actor.shopId, { direction: a.direction, counterparty: a.counterparty, amountSantim: santim, dueOn: a.due_date, note: a.note ?? null });
      return { text: `Recorded: ${a.direction === "payable" ? "you owe" : "owed to you by"} ${a.counterparty} ${formatBirr(santim)}, due ${a.due_date} (${displayEthiopian(a.due_date)}).` };
    }
    const paid = await payables.settleOldest(ctx.actor.shopId, a.direction, a.counterparty, santim);
    return { text: paid ? `Applied ${formatBirr(paid.applied)} to ${a.counterparty}. ${formatBirr(paid.remaining)} still open.` : `No open ${a.direction} for ${a.counterparty}.` };
  },
});

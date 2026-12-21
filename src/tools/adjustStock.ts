import { z } from "zod";
import * as inventory from "../repos/inventory";
import { stockStatus } from "../services/reports";
import { isoDate } from "./schema";
import { branchFor, defineTool } from "./types";

export const adjustStock = defineTool({
  name: "adjust_stock",
  description: "Record books received, sold, or a physical count for a title.",
  schema: z.object({
    title: z.string().min(1).describe("book title"),
    quantity: z.number().int().positive().describe("whole number of copies"),
    direction: z.enum(["received", "sold", "count"]),
    date: isoDate.optional(),
    branch: z.string().optional().describe("branch name"),
  }),
  allow: ["owner", "manager"],
  action: "change stock",
  reportsFacts: true,
  async handler(ctx, a) {
    const branch = branchFor(ctx, a.branch);
    const date = a.date ?? ctx.today;
    const tracked = await inventory.findItem(ctx.actor.shopId, a.title);
    if (!tracked && a.direction === "sold") return { text: `Not tracking stock for "${a.title}" yet, so only the sale was recorded. Tell me when you receive or count it.` };
    const item = tracked ?? (await inventory.upsertItem(ctx.actor.shopId, a.title));
    const current = await inventory.onHand(item.id, branch.id);
    const qty = a.direction === "received" ? a.quantity : a.direction === "sold" ? -a.quantity : a.quantity - current;

    if (current + qty < 0) return { text: `Only ${current} of "${a.title}" on record at ${branch.name}; selling ${a.quantity} would go negative. Count the stock or correct the number.`, final: true };
    if (qty !== 0) await inventory.addMove(ctx.actor.shopId, branch.id, item.id, qty, date);
    if (a.direction === "count") await inventory.markCounted(item.id, date);

    const s = await stockStatus(item, branch.id, ctx.today);
    const reorder = s.reorder ? `\nReorder suggested: ${s.daysLeft !== null ? `about ${s.daysLeft} days of stock left, supplier lead time ${s.lead_days} days` : "at or below the reorder point"}.` : "";
    return { text: `Stock updated\n${item.title} · ${branch.name}: ${s.onHand} on hand${reorder}` };
  },
});

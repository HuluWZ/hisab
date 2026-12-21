import { z } from "zod";
import { amountLine, dateLabel, humanFlags } from "./format";
import { postOrHold } from "../services/ledger";
import { dateFields, resolveDate } from "./schema";
import { branchFor, defineTool } from "./types";

const schema = z.object({
  kind: z.enum(["income", "expense"]),
  amount: z.number().positive().describe("amount in major units of the currency"),
  currency: z.string().default("ETB").describe("ETB by default, or USD/EUR"),
  fx_rate: z.number().positive().optional().describe("ETB per unit, only if the owner states a rate"),
  category: z.string().min(1).describe("e.g. sales, inventory, rent, transport, utilities, salaries, supplies"),
  counterparty: z.string().optional().describe("supplier or customer name"),
  note: z.string().optional(),
  ...dateFields,
  branch: z.string().optional().describe("branch name if stated"),
  items: z.array(z.object({ name: z.string(), qty: z.number(), unit_price: z.number() })).optional().describe("line items read from a receipt"),
  confidence: z.number().min(0).max(1).optional().describe("0 to 1: how sure you are of the extraction; 0.5 or lower if anything is unclear"),
});

export const logTransaction = defineTool({
  name: "log_transaction",
  description: "Record one income or expense. Amounts are in major units (birr or the stated currency). For a receipt photo include the items and an honest confidence.",
  schema,
  allow: ["owner", "manager"],
  action: "record entries",
  reportsFacts: true,
  async handler(ctx, a) {
    const branch = branchFor(ctx, a.branch);
    const date = resolveDate(a, ctx.today)!;
    const counterparty = a.counterparty?.trim() || null;
    const r = await postOrHold(ctx.actor, {
      kind: a.kind, amount: a.amount, currency: a.currency, fxRate: a.fx_rate, category: a.category, counterparty,
      note: a.note ?? null, date, branchId: branch.id, items: a.items, modelConfidence: a.confidence, hasPhoto: ctx.hasPhoto,
    }, ctx.nextIdemKey());

    if (r.outcome === "already_recorded") return { text: "Already recorded (duplicate delivery ignored)." };
    const who = counterparty ? `${counterparty} · ` : "";
    if (r.outcome === "held") {
      return { text: `Held for review #${r.reviewId}\n${amountLine(a.kind, r.santim, r.category)}\n${who}${dateLabel(date)}\nWhy: ${humanFlags(r.flags)}\nNot in the books yet. /approve ${r.reviewId} or /reject ${r.reviewId}` };
    }
    const rule = r.ruleApplied ? "\nCategory taken from a rule I learned from you." : "";
    return { text: `Logged #${r.entryId}\n${amountLine(a.kind, r.santim, r.category)}\n${who}${branch.name} · ${dateLabel(date)}${rule}` };
  },
});

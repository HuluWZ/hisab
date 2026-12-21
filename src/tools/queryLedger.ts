import { z } from "zod";
import { formatBirr } from "../domain/money";
import * as entries from "../repos/entries";
import { isoDate } from "./schema";
import { defineTool, scopeOf } from "./types";

const none = "No entries in that period.";

/** Fixed, parameterized, read-only queries scoped to the caller's branch. The model never writes SQL. */
export const queryLedger = defineTool({
  name: "query_ledger",
  description: "Answer a question about the books: totals, spending by category, top counterparties, recent entries, or the balance.",
  schema: z.object({
    query: z.enum(["totals", "by_category", "top_counterparties", "recent", "balance"]),
    from: isoDate.optional(),
    to: isoDate.optional(),
  }),
  allow: ["owner", "manager", "accountant"],
  action: "read the ledger",
  async handler(ctx, a) {
    const scope = scopeOf(ctx);
    if (a.query === "totals" || a.query === "balance") {
      const [from, to] = a.query === "balance" ? [undefined, undefined] : [a.from, a.to];
      const t = await entries.totals(scope, from, to);
      return { text: `Income ${formatBirr(t.income)}, expenses ${formatBirr(t.expense)}, net ${formatBirr(t.income - t.expense)}${from ? ` (${from} to ${to ?? "today"})` : " (all time)"}.` };
    }
    if (a.query === "by_category") {
      const rows = await entries.byCategory(scope, a.from, a.to);
      return { text: rows.length ? rows.map((r) => `${r.kind} · ${r.category}: ${formatBirr(Math.abs(r.total))}`).join("\n") : none };
    }
    if (a.query === "top_counterparties") {
      const rows = await entries.topCounterparties(scope, a.from, a.to);
      return { text: rows.length ? rows.map((r) => `${r.name}: ${formatBirr(r.total)}`).join("\n") : none };
    }
    const rows = await entries.recent(scope, a.from, a.to);
    return { text: rows.length ? rows.map((r) => `#${r.id} ${r.date} ${r.kind} ${formatBirr(r.amount_santim)} ${r.category}${r.counterparty ? ` · ${r.counterparty}` : ""}`).join("\n") : "No entries yet." };
  },
});

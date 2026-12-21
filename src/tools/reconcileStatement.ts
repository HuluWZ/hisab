import { z } from "zod";
import { addDays } from "../domain/ethcal";
import { formatBirr } from "../domain/money";
import { reconcile } from "../domain/reconcile";
import * as entries from "../repos/entries";
import { classifyLine, latestStatement, statementLines } from "../repos/ops";
import { defineTool } from "./types";

const WINDOW_DAYS = 3;
const MAX_LEFTOVERS_SHOWN = 8;

export const reconcileStatement = defineTool({
  name: "reconcile_statement",
  description: "Match the latest uploaded Telebirr or bank statement against the ledger and list what does not match.",
  schema: z.object({}),
  allow: ["owner", "accountant"],
  action: "reconcile statements",
  async handler(ctx) {
    const shopId = ctx.actor.shopId;
    const statement = await latestStatement(shopId);
    if (!statement) return { text: "No statement uploaded yet. Send me the Telebirr or bank statement as a CSV file (date, amount, description).", final: true };
    const rows = await statementLines(statement.id);
    if (!rows.length) return { text: "The statement has no lines." };

    const lines = rows.map((l) => ({ id: l.id, date: l.date, amount: l.amount_santim, description: l.description }));
    const dates = lines.map((l) => l.date).sort();
    const ledger = await entries.between(shopId, addDays(dates[0]!, -WINDOW_DAYS), addDays(dates[dates.length - 1]!, WINDOW_DAYS));
    const { results, summary } = reconcile(lines, ledger, await entries.knownCounterparties(shopId), WINDOW_DAYS);
    for (const r of results) await classifyLine(r.line.id, r.class, r.entryId ?? null, r.note ?? null);

    const left = results.filter((r) => r.class !== "matched").slice(0, MAX_LEFTOVERS_SHOWN);
    const head = `Statement ${statement.filename ?? `#${statement.id}`}: ${summary.matched} matched, ${summary.missing_receipt} missing receipt, ${summary.amount_mismatch} amount mismatch, ${summary.duplicate} duplicate, ${summary.unknown} unknown.`;
    const detail = left.map((r) => `- line ${r.line.id}: ${r.line.date} ${formatBirr(r.line.amount)} "${r.line.description}" => ${r.class}${r.note ? ` (${r.note})` : ""}`);
    return { text: left.length ? `${head}\nLeftovers to ask the owner about:\n${detail.join("\n")}` : head };
  },
});

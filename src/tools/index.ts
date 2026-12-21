import { adjustStock } from "./adjustStock";
import { askClarification } from "./askClarification";
import { exportSheet } from "./exportSheet";
import { forecastCash } from "./forecastCash";
import { getSummary } from "./getSummary";
import { logTransaction } from "./logTransaction";
import { queryLedger } from "./queryLedger";
import { reconcileStatement } from "./reconcileStatement";
import { recordPayable } from "./recordPayable";
import { ToolRegistry } from "./registry";
import { reverseEntry } from "./reverseEntry";
import { setReminder } from "./setReminder";

export const registry = new ToolRegistry([
  logTransaction, reverseEntry, queryLedger, setReminder, getSummary, exportSheet,
  askClarification, adjustStock, recordPayable, forecastCash, reconcileStatement,
]);

export type { ToolContext, ToolResult } from "./types";

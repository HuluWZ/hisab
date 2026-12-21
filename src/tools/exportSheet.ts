import { z } from "zod";
import { exportLedger } from "../infra/sheets";
import { defineTool } from "./types";

export const exportSheet = defineTool({
  name: "export_sheet",
  description: "Sync the whole ledger to Google Sheets.",
  schema: z.object({}),
  allow: ["owner", "accountant"],
  action: "export the ledger",
  reportsFacts: true,
  async handler(ctx) {
    return { text: await exportLedger(ctx.actor.shopId) };
  },
});

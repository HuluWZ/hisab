import { z } from "zod";
import { summaryText } from "../services/reports";
import { defineTool, scopeOf } from "./types";

export const getSummary = defineTool({
  name: "get_summary",
  description: "Profit and cash summary for the last week or month.",
  schema: z.object({ period: z.enum(["week", "month"]).default("week") }),
  allow: ["owner", "manager", "accountant"],
  action: "read summaries",
  async handler(ctx, { period }) {
    return { text: await summaryText(scopeOf(ctx), ctx.today, period === "week" ? 7 : 30) };
  },
});

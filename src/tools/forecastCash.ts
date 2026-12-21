import { z } from "zod";
import { forecastText } from "../services/reports";
import { defineTool } from "./types";

export const forecastCash = defineTool({
  name: "forecast_cash",
  description: "Project the next 30 days of cash and warn about a shortfall.",
  schema: z.object({}),
  allow: ["owner", "accountant"],
  action: "see the cash forecast",
  async handler(ctx) {
    return { text: await forecastText(ctx.actor.shopId, ctx.today) };
  },
});

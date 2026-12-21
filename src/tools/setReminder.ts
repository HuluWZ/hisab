import { z } from "zod";
import { displayEthiopian } from "../domain/ethcal";
import { ensureReminder } from "../repos/ops";
import { dateFields, resolveDate } from "./schema";
import { defineTool } from "./types";

export const setReminder = defineTool({
  name: "set_reminder",
  description: "Set a reminder on a Gregorian date or an Ethiopian-calendar date. Hisab nudges 7, 3 and 1 days before.",
  schema: z.object({ label: z.string().min(1).describe("what to remember"), ...dateFields }),
  allow: ["owner", "manager"],
  action: "set reminders",
  reportsFacts: true,
  async handler(ctx, a) {
    const due = resolveDate(a);
    if (!due) return { text: "I need a date (Gregorian or Ethiopian) for the reminder.", final: true };
    await ensureReminder(ctx.actor.shopId, a.label, due);
    return { text: `Reminder set: "${a.label}" on ${due} (${displayEthiopian(due)}). I'll nudge you 7, 3 and 1 days before.` };
  },
});

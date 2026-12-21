import { z } from "zod";
import { defineTool } from "./types";

export const askClarification = defineTool({
  name: "ask_clarification",
  description: "Ask one short question only when the amount, the direction (income or expense) or the date cannot be determined. Never ask for optional details such as titles, names or notes.",
  schema: z.object({ question: z.string().min(1).describe("the question to ask") }),
  allow: ["owner", "manager", "accountant"],
  action: "ask questions",
  async handler(_ctx, { question }) {
    return { text: question, final: true };
  },
});

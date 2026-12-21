import { randomInt } from "node:crypto";
import { sha256 } from "../core/crypto";
import { ForbiddenError, ValidationError } from "../core/errors";
import { approve, reject } from "../services/review";
import * as people from "../repos/people";
import * as review from "../repos/review";
import { formatBirr } from "../domain/money";
import type { ToolContext } from "../tools";
import { scopeOf } from "../tools/types";

export const HELP = `I'm Hisab, your shop's bookkeeper. Just talk to me:

• "sold 3 textbooks, 1,800 cash"
• "paid 12,500 to Abay Distributors for 40 novels"
• "we owe Abay 30,000 due Tir 15"
• "what did I spend on suppliers this month?"
• send a photo of a receipt
• send a Telebirr or bank statement CSV and I'll match it

Commands:
/review - entries waiting for approval
/approve <id> [category]
/reject <id>
/login - dashboard code
/addbranch <name>
/adduser <telegram id> <role> [branch]
   (role: owner, manager or accountant)`;

type Command = { ownerOnly?: boolean; action?: string; run(ctx: ToolContext, args: string[]): Promise<string> };

const ROLES: people.Role[] = ["owner", "manager", "accountant"];
const positiveInt = (raw: string | undefined, usage: string) => {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new ValidationError(usage);
  return n;
};

const commands: Record<string, Command> = {
  "/help": { run: async () => HELP },

  "/review": {
    async run(ctx) {
      const scope = scopeOf(ctx);
      const rows = (await review.list(scope.shopId, scope.branchId, 10)).filter((r) => r.status === "pending");
      if (!rows.length) return "Nothing waiting for review.";
      const lines = rows.map((r) => `#${r.id} ${r.payload.kind} ${formatBirr(r.payload.santim)} ${r.payload.counterparty ?? ""} (${r.payload.category}) - ${r.reason}`);
      return `${lines.join("\n")}\n\n/approve <id> [category] or /reject <id>`;
    },
  },

  "/approve": {
    ownerOnly: true, action: "approve held entries",
    run: (ctx, [id, ...category]) => approve(ctx.actor.shopId, positiveInt(id, "Usage: /approve <id> [category]"), ctx.actor.id, category.length ? { category: category.join(" ") } : {}),
  },

  "/reject": {
    ownerOnly: true, action: "reject held entries",
    run: (ctx, [id]) => reject(ctx.actor.shopId, positiveInt(id, "Usage: /reject <id>"), ctx.actor.id),
  },

  "/login": {
    async run(ctx) {
      const code = String(randomInt(100000, 999999));
      await people.issueLoginCode(ctx.actor.id, sha256(code));
      return `Your dashboard code: ${code}\nIt works once, for 10 minutes.`;
    },
  },

  "/addbranch": {
    ownerOnly: true, action: "add branches",
    async run(ctx, args) {
      const name = args.join(" ").trim();
      if (!name) throw new ValidationError("Usage: /addbranch <name>");
      await people.addBranch(ctx.actor.shopId, name);
      return `Branch "${name}" is ready.`;
    },
  },

  "/adduser": {
    ownerOnly: true, action: "add people",
    async run(ctx, [telegramId, role, ...branchName]) {
      const usage = "Usage: /adduser <telegram id> <owner|manager|accountant> [branch]";
      const id = positiveInt(telegramId, usage);
      if (!ROLES.includes(role as people.Role)) throw new ValidationError(usage);
      const branch = branchName.length ? ctx.branches.find((b) => b.name.toLowerCase() === branchName.join(" ").toLowerCase()) : undefined;
      if (role === "manager" && !branch) throw new ValidationError("A manager needs a branch that exists, e.g. /adduser 12345 manager Bole");
      const added = await people.addPerson(ctx.actor.shopId, id, role as people.Role, role === "manager" ? branch!.id : null);
      if (!added.length) throw new ValidationError(`${id} is already registered, so I left them as they are.`);
      return `Added ${id} as ${role}${branch ? ` for ${branch.name}` : ""}. They can message me now; I recognise them by their Telegram id.`;
    },
  },
};

/** Runs a slash command. Unknown commands get a hint; role and validation failures surface as typed errors. */
export async function runCommand(ctx: ToolContext, text: string): Promise<string> {
  const [raw, ...args] = text.trim().split(/\s+/);
  const cmd = commands[raw!.split("@")[0]!];
  if (!cmd) return "I don't know that command. /help lists what I can do.";
  if (cmd.ownerOnly && ctx.actor.role !== "owner") throw new ForbiddenError(cmd.action ?? "do that");
  return cmd.run(ctx, args);
}

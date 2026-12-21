import type { z } from "zod";
import type { Branch, Person, Role } from "../repos/people";
import type { Scope } from "../repos/entries";

export type ToolContext = {
  actor: Person;
  branches: Branch[];
  today: string;
  hasPhoto: boolean;
  /** Stable per Telegram update and call order, so a retried webhook cannot double-book. */
  nextIdemKey(): string;
};

/** `final` ends the agent loop and sends the text to the user as-is (used to ask a question). */
/** `authoritative` text is code-written fact about what changed; the agent sends it as-is instead of letting the model retell it. */
export type ToolResult = { text: string; final?: boolean; authoritative?: boolean };

export type ToolDefinition<S extends z.ZodTypeAny = z.ZodTypeAny> = {
  name: string;
  description: string;
  schema: S;
  allow: readonly Role[];
  /** Completes "Your role cannot ___." when the caller is not allowed. */
  action: string;
  /** True for tools that change data: their result text is the reply. */
  reportsFacts?: boolean;
  handler(ctx: ToolContext, args: z.infer<S>): Promise<ToolResult>;
};

export const defineTool = <S extends z.ZodTypeAny>(def: ToolDefinition<S>): ToolDefinition<S> => def;

export const scopeOf = (ctx: ToolContext): Scope => ({ shopId: ctx.actor.shopId, branchId: ctx.actor.role === "manager" ? ctx.actor.branchId : null });

/** A manager always acts in their own branch; others pick by name, defaulting to the first. */
export function branchFor(ctx: ToolContext, name?: string): Branch {
  const own = ctx.actor.role === "manager" ? ctx.branches.find((b) => b.id === ctx.actor.branchId) : undefined;
  return own ?? (name ? ctx.branches.find((b) => b.name.toLowerCase().includes(name.toLowerCase())) : undefined) ?? ctx.branches[0]!;
}

import { ForbiddenError, toAppError, userMessage } from "../core/errors";
import { log } from "../core/log";
import { toGemini } from "./schema";
import type { ToolContext, ToolDefinition, ToolResult } from "./types";

/** Looks tools up by name and wraps every call in the same checks: role, argument validation, error handling. */
export class ToolRegistry {
  private readonly byName = new Map<string, ToolDefinition<any>>();

  constructor(tools: ToolDefinition<any>[]) {
    for (const t of tools) {
      if (this.byName.has(t.name)) throw new Error(`duplicate tool ${t.name}`);
      this.byName.set(t.name, t);
    }
  }

  declarations() {
    return [...this.byName.values()].map((t) => ({ name: t.name, description: t.description, parameters: toGemini(t.schema) }));
  }

  async run(ctx: ToolContext, name: string, rawArgs: unknown): Promise<ToolResult> {
    const tool = this.byName.get(name);
    if (!tool) return { text: `I don't have a tool called ${name}.` };
    try {
      if (!tool.allow.includes(ctx.actor.role)) throw new ForbiddenError(tool.action);
      const result = await tool.handler(ctx, tool.schema.parse(rawArgs ?? {}));
      return tool.reportsFacts ? { ...result, authoritative: true } : result;
    } catch (e) {
      const err = toAppError(e);
      if (!err.expected) log.error("tool_failed", err, { tool: name, shopId: ctx.actor.shopId });
      return { text: userMessage(err), authoritative: true };
    }
  }
}

import type { ToolCall, ToolSchema } from "../agents/AgentAdapter.js";

/**
 * CapabilityBus — the single, permissioned gateway through which the agent acts on the
 * world: terminal, git, filesystem, local DB, skills (ARCHITECTURE.md §3, pillars 5–6).
 *
 * Every tool call passes a permission gate (allow / allow-always / deny). Tools declare a
 * risk level; destructive operations always require explicit confirmation regardless of
 * "allow-always".
 */

export type Risk = "safe" | "mutating" | "destructive";

export type PermissionDecision = "allow" | "allow-always" | "deny";

export interface ToolContext {
  workspaceRoot: string;
  signal?: AbortSignal;
}

export interface Tool {
  readonly schema: ToolSchema;
  readonly risk: Risk;
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<string>;
}

/** UI prompt seam — the renderer implements this to ask the user. */
export interface PermissionGate {
  request(tool: Tool, call: ToolCall): Promise<PermissionDecision>;
}

export class CapabilityBus {
  private readonly tools = new Map<string, Tool>();
  private readonly alwaysAllowed = new Set<string>();

  constructor(
    private readonly gate: PermissionGate,
    private readonly ctx: ToolContext,
  ) {}

  register(tool: Tool): void {
    this.tools.set(tool.schema.name, tool);
  }

  /** Schemas advertised to the agent each turn. */
  schemas(): ToolSchema[] {
    return [...this.tools.values()].map((t) => t.schema);
  }

  async dispatch(call: ToolCall): Promise<string> {
    const tool = this.tools.get(call.name);
    if (!tool) throw new Error(`Unknown tool: ${call.name}`);

    // Destructive actions are never silently auto-approved.
    const preApproved = tool.risk !== "destructive" && this.alwaysAllowed.has(call.name);
    if (!preApproved) {
      const decision = await this.gate.request(tool, call);
      if (decision === "deny") {
        return `Denied by user: ${call.name}`;
      }
      if (decision === "allow-always" && tool.risk !== "destructive") {
        this.alwaysAllowed.add(call.name);
      }
    }

    return tool.run(call.arguments, this.ctx);
  }
}

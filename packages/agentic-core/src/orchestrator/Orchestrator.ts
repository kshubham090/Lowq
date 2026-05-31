import type { AgentAdapter, Message } from "../agents/AgentAdapter.js";
import type { CapabilityBus } from "../capabilities/CapabilityBus.js";
import type { ContextRetriever, RankedContext } from "../context-graph/Retriever.js";
import type { MemoryStore } from "../memory/MemoryStore.js";

/**
 * Orchestrator — drives the agentic loop (ARCHITECTURE.md §3):
 *
 *   retrieve context → ask agent → run tool calls → feed results back → repeat
 *   → write memory.
 *
 * It owns the loop; the agent owns the reasoning. All AI goes through the BYO adapter.
 */

export interface RunResult {
  finalText: string;
  steps: number;
}

export class Orchestrator {
  constructor(
    private readonly agent: AgentAdapter,
    private readonly bus: CapabilityBus,
    private readonly retriever: ContextRetriever,
    private readonly memory: MemoryStore,
    private readonly maxSteps = 16,
  ) {}

  async run(userGoal: string, signal?: AbortSignal): Promise<RunResult> {
    const context = await this.retriever.retrieve(userGoal);
    const recalled = await this.memory.recall(userGoal);

    const messages: Message[] = [
      { role: "system", content: this.systemPrompt(context, recalled) },
      { role: "user", content: userGoal },
    ];

    let steps = 0;
    while (steps < this.maxSteps) {
      if (signal?.aborted) return { finalText: "(aborted)", steps };
      steps++;

      const res = await this.agent.complete({
        messages,
        tools: this.bus.schemas(),
        signal,
      });

      if (res.stopReason !== "tool_use" || res.toolCalls.length === 0) {
        await this.memory.remember(userGoal, res.text);
        return { finalText: res.text, steps };
      }

      messages.push({ role: "assistant", content: res.text });
      for (const call of res.toolCalls) {
        const output = await this.bus.dispatch(call);
        messages.push({ role: "tool", content: output, toolCallId: call.id });
      }
    }

    return { finalText: "(reached max steps)", steps };
  }

  private systemPrompt(
    context: RankedContext[],
    recalled: string[],
  ): string {
    const ctx = context
      .map((c) => `- [${c.node.kind}] ${c.node.name} (${c.node.path ?? "n/a"})`)
      .join("\n");
    const mem = recalled.map((m) => `- ${m}`).join("\n");
    return [
      "You are the coding agent embedded in Lowq.",
      "Use the provided tools to inspect and modify the project. Prefer the context graph.",
      "",
      "## Retrieved context",
      ctx || "(none)",
      "",
      "## Recalled memory",
      mem || "(none)",
    ].join("\n");
  }
}

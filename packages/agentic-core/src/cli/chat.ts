/**
 * Phase 1 vertical slice — a CLI harness that drives the full agentic loop end-to-end
 * against a real Anthropic-backed agent.
 *
 * It wires: BYO adapter → Orchestrator → (no-op) retriever + in-memory memory + an
 * auto-allow capability bus. No context graph and no tools yet — this proves the AI path
 * and the loop before Phase 2/3 add the graph and real tools.
 *
 *   ANTHROPIC_API_KEY=sk-... npx tsx src/cli/chat.ts "explain what Lowq is in one sentence"
 *
 * Optional: LOWQ_MODEL to override the model id.
 */
import { InMemoryAgentRegistry } from "../agents/AgentAdapter.js";
import { ClaudeAdapter } from "../agents/ClaudeAdapter.js";
import { CapabilityBus, type PermissionGate } from "../capabilities/CapabilityBus.js";
import type { ContextRetriever } from "../context-graph/Retriever.js";
import { InMemoryMemoryStore } from "../memory/MemoryStore.js";
import { Orchestrator } from "../orchestrator/Orchestrator.js";

async function main(): Promise<void> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error("Set ANTHROPIC_API_KEY to run the chat harness.");
    process.exit(1);
  }

  const goal =
    process.argv.slice(2).join(" ").trim() ||
    "Say hello and explain what Lowq is in one sentence.";

  const adapter = new ClaudeAdapter({
    apiKey,
    ...(process.env.LOWQ_MODEL ? { model: process.env.LOWQ_MODEL } : {}),
  });

  const registry = new InMemoryAgentRegistry();
  registry.register(adapter);

  // Phase 1: empty context + auto-allow gate + no registered tools.
  const noopRetriever: ContextRetriever = { async retrieve() { return []; } };
  const autoAllowGate: PermissionGate = { async request() { return "allow"; } };
  const bus = new CapabilityBus(autoAllowGate, { workspaceRoot: process.cwd() });
  const memory = new InMemoryMemoryStore();

  const orchestrator = new Orchestrator(registry.active(), bus, noopRetriever, memory);

  console.error(`> ${goal}\n`);
  const result = await orchestrator.run(goal);
  console.log(result.finalText);
  console.error(`\n(${result.steps} step${result.steps === 1 ? "" : "s"})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

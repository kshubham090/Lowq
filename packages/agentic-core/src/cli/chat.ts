/**
 * Phase 1 vertical slice — a CLI harness that drives the full agentic loop end-to-end using
 * whatever coding agent the user ALREADY has installed (Claude Code or Codex).
 *
 * No API key. It auto-detects the agent via the user's existing subscription auth:
 *
 *   npx tsx src/cli/chat.ts "explain what Lowq is in one sentence"
 *
 * It wires: detected BYO agent → Orchestrator → (no-op) retriever + in-memory memory +
 * auto-allow capability bus. No context graph and no Lowq-side tools yet (the agent brings
 * its own) — this proves the auto-detect + loop path before Phase 2/3.
 */
import { buildAgentRegistry } from "../agents/detect.js";
import { CapabilityBus, type PermissionGate } from "../capabilities/CapabilityBus.js";
import type { ContextRetriever } from "../context-graph/Retriever.js";
import { InMemoryMemoryStore } from "../memory/MemoryStore.js";
import { Orchestrator } from "../orchestrator/Orchestrator.js";

async function main(): Promise<void> {
  const goal =
    process.argv.slice(2).join(" ").trim() ||
    "Say hello and explain what Lowq is in one sentence.";

  const { registry, found } = await buildAgentRegistry({ cwd: process.cwd() });

  if (found.length === 0) {
    // Not a key blocker — just a one-time nudge to install a coding agent.
    console.error(
      "No coding agent found on PATH.\n" +
        "Install Claude Code (`claude`) or Codex (`codex`) — once it's signed in to your\n" +
        "existing subscription, Lowq uses it automatically. No API key needed.",
    );
    process.exit(1);
  }

  const active = registry.active();
  console.error(`✓ Using ${active.displayName} (auto-detected)\n> ${goal}\n`);

  // Phase 1: empty context + auto-allow gate + no Lowq-side tools (agent brings its own).
  const noopRetriever: ContextRetriever = { async retrieve() { return []; } };
  const autoAllowGate: PermissionGate = { async request() { return "allow"; } };
  const bus = new CapabilityBus(autoAllowGate, { workspaceRoot: process.cwd() });
  const memory = new InMemoryMemoryStore();

  const orchestrator = new Orchestrator(active, bus, noopRetriever, memory);

  const result = await orchestrator.run(goal);
  console.log(result.finalText);
  console.error(`\n(${result.steps} step${result.steps === 1 ? "" : "s"})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

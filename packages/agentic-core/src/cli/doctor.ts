/**
 * `lowq doctor` — reports which coding agent Lowq auto-detected. No API key, no LLM call;
 * just probes PATH so the user can confirm their setup at a glance.
 *
 *   npx tsx src/cli/doctor.ts
 */
import { detectAgents } from "../agents/detect.js";
import { KNOWN_AGENT_SPECS } from "../agents/CliCodingAgent.js";

async function main(): Promise<void> {
  const found = await detectAgents({ cwd: process.cwd() });
  const foundIds = new Set(found.map((a) => a.id));

  console.log("Lowq — coding agent detection\n");
  for (const spec of KNOWN_AGENT_SPECS) {
    const ok = foundIds.has(spec.id);
    console.log(`  ${ok ? "✓" : "·"} ${spec.displayName.padEnd(14)} (${spec.bin})  ${ok ? "detected" : "not found"}`);
  }

  console.log("");
  if (found.length === 0) {
    console.log("No agent detected. Install Claude Code or Codex — once signed in to your");
    console.log("existing subscription, Lowq uses it automatically. No API key needed.");
    process.exit(1);
  }
  console.log(`Active: ${found[0]!.displayName}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import {
  CliCodingAgent,
  KNOWN_AGENT_SPECS,
  runCli,
  type CliAgentSpec,
} from "./CliCodingAgent.js";
import { InMemoryAgentRegistry } from "./AgentAdapter.js";

/**
 * Auto-detection — at startup Lowq probes PATH for installed coding-agent CLIs and wires up
 * whichever it finds. The user does nothing: if they have Claude Code or Codex, it just works.
 *
 * This is the "don't make life hard" path: no key prompt, no settings, no blocker. We only
 * tell the user something if we find *nothing at all*.
 */

export interface DetectOptions {
  cwd?: string;
  timeoutMs?: number;
  embedder?: (texts: string[], signal?: AbortSignal) => Promise<number[][]>;
  /** Override which CLIs to look for; defaults to the known set. */
  specs?: CliAgentSpec[];
}

/** Is this CLI installed and runnable? */
async function isAvailable(spec: CliAgentSpec): Promise<boolean> {
  try {
    const { code } = await runCli(spec.bin, spec.versionArgs, { timeoutMs: 5000 });
    return code === 0;
  } catch {
    return false; // ENOENT etc. — not installed
  }
}

/** Return adapters for every coding-agent CLI found on the machine, in preference order. */
export async function detectAgents(opts: DetectOptions = {}): Promise<CliCodingAgent[]> {
  const specs = opts.specs ?? KNOWN_AGENT_SPECS;
  const checks = await Promise.all(
    specs.map(async (spec) => ((await isAvailable(spec)) ? spec : undefined)),
  );
  return checks
    .filter((s): s is CliAgentSpec => s !== undefined)
    .map(
      (spec) =>
        new CliCodingAgent(spec, {
          ...(opts.cwd !== undefined ? { cwd: opts.cwd } : {}),
          ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
          ...(opts.embedder !== undefined ? { embedder: opts.embedder } : {}),
        }),
    );
}

/**
 * One-call startup helper: detect installed agents and return a registry with the first one
 * active. Returns an empty registry (and `found: false`) if nothing is installed — the
 * caller decides how to nudge the user, but nothing is *blocked*.
 */
export async function buildAgentRegistry(
  opts: DetectOptions = {},
): Promise<{ registry: InMemoryAgentRegistry; found: CliCodingAgent[] }> {
  const found = await detectAgents(opts);
  const registry = new InMemoryAgentRegistry();
  for (const agent of found) registry.register(agent);
  return { registry, found };
}

import { spawn } from "node:child_process";
import type {
  AgentAdapter,
  CompletionRequest,
  CompletionResult,
  Message,
  StreamChunk,
} from "./AgentAdapter.js";

/**
 * Drives a coding-agent CLI the user has ALREADY installed and authenticated — Claude Code
 * (`claude`) or Codex (`codex`) — through their existing subscription.
 *
 * No API key. No config. If the binary is on PATH, Lowq uses it. This is the whole point:
 * the user paid for a sub; we don't make them paste a key to use what they own.
 *
 * These CLIs are themselves agents with their own tool loops (terminal, fs, git). So from
 * Lowq's side they behave as a single-shot `complete()`: we hand the CLI the prompt (with
 * retrieved context folded in) and it does the work in the project directory. Lowq's own
 * Capability Bus tools are therefore optional, not required, when a CLI agent is active.
 */
export interface CliAgentSpec {
  id: string;
  displayName: string;
  /** Executable name resolved on PATH, e.g. "claude" or "codex". */
  bin: string;
  /** Flags passed to run a one-shot, non-interactive completion. Prompt goes via stdin. */
  runArgs: string[];
  /** Flags to probe availability/version. */
  versionArgs: string[];
  /** Extract the final assistant text from the CLI's stdout. */
  parseOutput(stdout: string): string;
}

/** Claude Code in print mode with JSON output. */
export const CLAUDE_CODE_SPEC: CliAgentSpec = {
  id: "claude-code",
  displayName: "Claude Code",
  bin: "claude",
  runArgs: ["-p", "--output-format", "json"],
  versionArgs: ["--version"],
  parseOutput(stdout: string): string {
    try {
      const json = JSON.parse(stdout) as { result?: string };
      return json.result ?? stdout.trim();
    } catch {
      return stdout.trim();
    }
  },
};

/** OpenAI Codex CLI in non-interactive exec mode. */
export const CODEX_SPEC: CliAgentSpec = {
  id: "codex",
  displayName: "Codex",
  bin: "codex",
  runArgs: ["exec", "-"], // read prompt from stdin
  versionArgs: ["--version"],
  parseOutput(stdout: string): string {
    return stdout.trim();
  },
};

export const KNOWN_AGENT_SPECS: CliAgentSpec[] = [CLAUDE_CODE_SPEC, CODEX_SPEC];

export class CliCodingAgent implements AgentAdapter {
  readonly id: string;
  readonly displayName: string;

  constructor(
    private readonly spec: CliAgentSpec,
    private readonly opts: {
      cwd?: string;
      timeoutMs?: number;
      /** Embeddings for the context graph — the CLIs don't embed, so a local embedder. */
      embedder?: (texts: string[], signal?: AbortSignal) => Promise<number[][]>;
    } = {},
  ) {
    this.id = spec.id;
    this.displayName = spec.displayName;
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    const prompt = buildPrompt(req.messages);
    const { stdout } = await runCli(this.spec.bin, this.spec.runArgs, {
      input: prompt,
      cwd: this.opts.cwd,
      timeoutMs: this.opts.timeoutMs,
      signal: req.signal,
    });
    // The CLI agent ran its own tool loop internally; from here it's a final answer.
    return { text: this.spec.parseOutput(stdout), toolCalls: [], stopReason: "end" };
  }

  async *stream(req: CompletionRequest): AsyncIterable<StreamChunk> {
    // Phase 1: buffer then emit. Token streaming via the CLIs' stream-json mode is Phase 3.
    const result = await this.complete(req);
    yield { type: "text", delta: result.text };
    yield { type: "done", result };
  }

  async embed(texts: string[], signal?: AbortSignal): Promise<number[][]> {
    if (!this.opts.embedder) {
      throw new Error(
        `${this.displayName} does not provide embeddings — Lowq uses a bundled local ` +
          `embedder (e.g. Ollama) for the context graph. None configured.`,
      );
    }
    return this.opts.embedder(texts, signal);
  }
}

/** Flatten the message list into a single prompt for a CLI agent. */
function buildPrompt(messages: Message[]): string {
  const parts: string[] = [];
  for (const m of messages) {
    switch (m.role) {
      case "system":
        parts.push(m.content);
        break;
      case "user":
        parts.push(`\n[User]\n${m.content}`);
        break;
      case "assistant":
        parts.push(`\n[Assistant]\n${m.content}`);
        break;
      case "tool":
        parts.push(`\n[Tool result]\n${m.content}`);
        break;
    }
  }
  return parts.join("\n").trim();
}

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Spawn a CLI, pipe `input` to stdin, capture stdout/stderr. */
export function runCli(
  bin: string,
  args: string[],
  opts: { input?: string; cwd?: string; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<RunResult> {
  return new Promise<RunResult>((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd: opts.cwd,
      // shell:true lets Windows resolve `claude.cmd` / `codex.cmd` via PATHEXT.
      shell: process.platform === "win32",
      signal: opts.signal,
    });

    let stdout = "";
    let stderr = "";
    let timer: NodeJS.Timeout | undefined;

    if (opts.timeoutMs) {
      timer = setTimeout(() => child.kill(), opts.timeoutMs);
    }

    child.stdout.on("data", (d: Buffer) => (stdout += d.toString()));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
    child.on("error", (err) => {
      if (timer) clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });

    if (opts.input !== undefined) {
      child.stdin.write(opts.input);
    }
    child.stdin.end();
  });
}

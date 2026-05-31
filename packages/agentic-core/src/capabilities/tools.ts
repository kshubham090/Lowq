import { readFile, writeFile, readdir, mkdir } from "node:fs/promises";
import { resolve, relative, isAbsolute, dirname, sep } from "node:path";
import type { CapabilityBus, Tool, ToolContext } from "./CapabilityBus.js";
import { spawnCapture } from "../util/exec.js";

/**
 * Built-in Capability Bus tools — terminal, git, and filesystem as REAL, permissioned
 * operations (Phase 3). Each declares a risk level so the bus gates it correctly:
 *   - safe        → can be "allow-always"ed (reads)
 *   - mutating    → can be "allow-always"ed (local writes/commits)
 *   - destructive → ALWAYS prompts, never auto-approved (push, reset)
 *
 * When a CLI coding agent (Claude Code/Codex) is active it has its own tools, so these are
 * optional for it — but Lowq itself uses them (the apply/verify step, git UI, briefings) and
 * any tool-emitting adapter can call them.
 */

const MAX_READ_BYTES = 100 * 1024;

/** Resolve a workspace-relative path and reject anything escaping the root. */
function safePath(root: string, p: string): string {
  const abs = resolve(root, p);
  const rel = relative(root, abs);
  if (rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) {
    throw new Error(`Path escapes workspace: ${p}`);
  }
  return abs;
}

function tail(s: string, max = 60_000): string {
  return s.length > max ? "…(truncated)\n" + s.slice(-max) : s;
}

// ── Filesystem ────────────────────────────────────────────────────────────────

export const fsReadTool: Tool = {
  risk: "safe",
  schema: {
    name: "fs_read",
    description: "Read a file or list a directory within the workspace.",
    parameters: {
      type: "object",
      properties: {
        op: { type: "string", enum: ["read", "list"] },
        path: { type: "string" },
      },
      required: ["op", "path"],
    },
  },
  async run(args: Record<string, unknown>, ctx: ToolContext): Promise<string> {
    const target = safePath(ctx.workspaceRoot, String(args.path));
    if (args.op === "list") {
      const entries = await readdir(target, { withFileTypes: true });
      return entries
        .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
        .sort()
        .join("\n");
    }
    const buf = await readFile(target);
    const text = buf.subarray(0, MAX_READ_BYTES).toString("utf8");
    return buf.length > MAX_READ_BYTES ? text + "\n…(truncated)" : text;
  },
};

export const fsWriteTool: Tool = {
  risk: "mutating",
  schema: {
    name: "fs_write",
    description: "Create or overwrite a file within the workspace (creates parent dirs).",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string" },
        content: { type: "string" },
      },
      required: ["path", "content"],
    },
  },
  async run(args: Record<string, unknown>, ctx: ToolContext): Promise<string> {
    const target = safePath(ctx.workspaceRoot, String(args.path));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, String(args.content), "utf8");
    return `Wrote ${String(args.path)} (${String(args.content).length} bytes)`;
  },
};

// ── Terminal ──────────────────────────────────────────────────────────────────

export const terminalTool: Tool = {
  risk: "mutating",
  schema: {
    name: "terminal_run",
    description: "Run a shell command in the workspace and return its combined output.",
    parameters: {
      type: "object",
      properties: {
        command: { type: "string" },
        timeoutMs: { type: "number", default: 120000 },
      },
      required: ["command"],
    },
  },
  async run(args: Record<string, unknown>, ctx: ToolContext): Promise<string> {
    const res = await spawnCapture(String(args.command), [], {
      cwd: ctx.workspaceRoot,
      shell: true,
      timeoutMs: typeof args.timeoutMs === "number" ? args.timeoutMs : 120_000,
      signal: ctx.signal,
    });
    const parts = [`exit: ${res.timedOut ? "timeout" : res.code}`];
    if (res.stdout) parts.push(tail(res.stdout));
    if (res.stderr) parts.push("[stderr]\n" + tail(res.stderr));
    return parts.join("\n");
  },
};

// ── Git (split by risk) ─────────────────────────────────────────────────────────

async function git(ctx: ToolContext, args: string[]): Promise<string> {
  const res = await spawnCapture("git", args, { cwd: ctx.workspaceRoot, signal: ctx.signal });
  const out = (res.stdout + (res.stderr ? "\n" + res.stderr : "")).trim();
  if (res.code !== 0) throw new Error(`git ${args[0]} failed (${res.code}):\n${out}`);
  return out || `git ${args[0]}: ok`;
}

export const gitReadTool: Tool = {
  risk: "safe",
  schema: {
    name: "git_read",
    description: "Read-only git: status, diff, log, or current branch.",
    parameters: {
      type: "object",
      properties: {
        op: { type: "string", enum: ["status", "diff", "log", "branch"] },
        path: { type: "string" },
      },
      required: ["op"],
    },
  },
  async run(args: Record<string, unknown>, ctx: ToolContext): Promise<string> {
    const path = args.path ? [String(args.path)] : [];
    switch (args.op) {
      case "status": return git(ctx, ["status", "--porcelain=v1", "-b"]);
      case "diff": return git(ctx, ["diff", ...path]);
      case "log": return git(ctx, ["log", "--oneline", "-n", "20"]);
      case "branch": return git(ctx, ["branch", "--show-current"]);
      default: throw new Error(`Unknown git_read op: ${String(args.op)}`);
    }
  },
};

export const gitCommitTool: Tool = {
  risk: "mutating",
  schema: {
    name: "git_commit",
    description: "Stage paths (or all) and create a commit. Local and reversible.",
    parameters: {
      type: "object",
      properties: {
        message: { type: "string" },
        paths: { type: "array", items: { type: "string" } },
      },
      required: ["message"],
    },
  },
  async run(args: Record<string, unknown>, ctx: ToolContext): Promise<string> {
    const paths = Array.isArray(args.paths) && args.paths.length
      ? (args.paths as string[])
      : ["-A"];
    await git(ctx, ["add", ...paths]);
    await git(ctx, ["commit", "-m", String(args.message)]);
    const hash = await git(ctx, ["rev-parse", "--short", "HEAD"]);
    return `Committed ${hash}: ${String(args.message)}`;
  },
};

export const gitPushTool: Tool = {
  // Destructive: publishes to a remote (hard to reverse) — ALWAYS prompts.
  risk: "destructive",
  schema: {
    name: "git_push",
    description: "Push the current branch to a remote. Publishes — always requires confirmation.",
    parameters: {
      type: "object",
      properties: {
        remote: { type: "string", default: "origin" },
        branch: { type: "string" },
      },
    },
  },
  async run(args: Record<string, unknown>, ctx: ToolContext): Promise<string> {
    const remote = args.remote ? String(args.remote) : "origin";
    const branch = args.branch ? [String(args.branch)] : [];
    return git(ctx, ["push", remote, ...branch]);
  },
};

// ── Registration ──────────────────────────────────────────────────────────────

export const BUILTIN_TOOLS: Tool[] = [
  fsReadTool,
  fsWriteTool,
  terminalTool,
  gitReadTool,
  gitCommitTool,
  gitPushTool,
];

/** Register all built-in tools onto a CapabilityBus. */
export function registerBuiltinTools(bus: CapabilityBus): void {
  for (const tool of BUILTIN_TOOLS) bus.register(tool);
}

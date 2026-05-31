import type { Tool, ToolContext } from "./CapabilityBus.js";

/**
 * Built-in tools (Phase 3 stubs). Terminal + Git wrap capabilities the Code-OSS shell
 * already provides (xterm.js pty, the Git extension); FileSystem wraps the workspace FS.
 * Real implementations live behind these signatures.
 */

export const terminalTool: Tool = {
  risk: "mutating",
  schema: {
    name: "terminal.run",
    description: "Run a shell command in the workspace terminal and return its output.",
    parameters: {
      type: "object",
      properties: { command: { type: "string" } },
      required: ["command"],
    },
  },
  async run(args: Record<string, unknown>, _ctx: ToolContext): Promise<string> {
    // Phase 3: spawn in a pty, stream stdout/stderr back into agent context.
    throw new Error(`terminal.run not implemented: ${String(args.command)}`);
  },
};

export const gitTool: Tool = {
  // "mutating" by default; the implementation flags force-push / reset --hard as destructive.
  risk: "mutating",
  schema: {
    name: "git",
    description: "Structured git operations: status, diff, branch, stage, commit, push, pr.",
    parameters: {
      type: "object",
      properties: {
        op: { type: "string", enum: ["status", "diff", "branch", "stage", "commit", "push", "pr"] },
        args: { type: "object" },
      },
      required: ["op"],
    },
  },
  async run(args: Record<string, unknown>, _ctx: ToolContext): Promise<string> {
    throw new Error(`git not implemented: ${String(args.op)}`);
  },
};

export const fileSystemTool: Tool = {
  risk: "mutating",
  schema: {
    name: "fs",
    description: "Read, write, or list files within the workspace.",
    parameters: {
      type: "object",
      properties: {
        op: { type: "string", enum: ["read", "write", "list"] },
        path: { type: "string" },
        content: { type: "string" },
      },
      required: ["op", "path"],
    },
  },
  async run(args: Record<string, unknown>, _ctx: ToolContext): Promise<string> {
    throw new Error(`fs not implemented: ${String(args.op)} ${String(args.path)}`);
  },
};

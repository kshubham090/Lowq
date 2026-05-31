import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * McpManager — connects MCP servers to the user's coding agent by managing its MCP config.
 *
 * Claude Code reads a project-scoped `.mcp.json`; Codex has an equivalent. On project open
 * Lowq calls `autowireContextGraph()` so the agent automatically gains the context-graph
 * tools — the user does nothing. Marketplace installs (McpRegistry) also flow through here.
 */

export interface McpServerConfig {
  /** Command Lowq (or a marketplace server) runs to serve the MCP over stdio. */
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

interface McpConfigFile {
  mcpServers: Record<string, McpServerConfig>;
}

export class McpManager {
  constructor(private readonly projectRoot: string) {}

  private get configPath(): string {
    return join(this.projectRoot, ".mcp.json");
  }

  private async read(): Promise<McpConfigFile> {
    try {
      const raw = await readFile(this.configPath, "utf8");
      const parsed = JSON.parse(raw) as Partial<McpConfigFile>;
      return { mcpServers: parsed.mcpServers ?? {} };
    } catch {
      return { mcpServers: {} };
    }
  }

  private async write(config: McpConfigFile): Promise<void> {
    await writeFile(this.configPath, JSON.stringify(config, null, 2) + "\n", "utf8");
  }

  /** Add or update a server entry (idempotent). */
  async addServer(name: string, config: McpServerConfig): Promise<void> {
    const current = await this.read();
    current.mcpServers[name] = config;
    await this.write(current);
  }

  async removeServer(name: string): Promise<void> {
    const current = await this.read();
    delete current.mcpServers[name];
    await this.write(current);
  }

  async listServers(): Promise<string[]> {
    return Object.keys((await this.read()).mcpServers);
  }

  /**
   * Auto-wire Lowq's context-graph server so the agent gets project context for free.
   * Called at startup. `lowq mcp context-graph` is the Lowq-served stdio entrypoint.
   */
  async autowireContextGraph(): Promise<void> {
    await this.addServer("lowq-context", {
      command: "lowq",
      args: ["mcp", "context-graph", "--project", this.projectRoot],
    });
  }
}

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { GraphEngine } from "../context-graph/GraphEngine.js";
import type { ContextRetriever } from "../context-graph/Retriever.js";

/**
 * ContextGraphMcpServer — exposes the project's context graph as MCP tools so the user's
 * coding agent (Claude Code / Codex) gets project context AUTOMATICALLY.
 *
 * This is how "Claude agents get auto context of the project" works: Lowq serves this over
 * stdio and auto-wires it into the agent's MCP config (see McpManager). The agent then calls
 * `context_search` / `context_neighbors` on demand instead of us stuffing everything into the
 * prompt — cheaper, fresher, and the agent decides what it needs.
 *
 * The tool handlers below are REAL (they query the graph). Only the stdio transport is a
 * Phase-2 stub — wire @modelcontextprotocol/sdk's Server + StdioServerTransport there.
 */

export interface McpToolDef {
  name: string;
  description: string;
  /** JSON Schema for the tool's arguments. */
  inputSchema: Record<string, unknown>;
}

export interface McpServer {
  readonly name: string;
  listTools(): McpToolDef[];
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>;
  /** Begin serving over a transport (stdio). Phase 2. */
  start(): Promise<void>;
}

export class ContextGraphMcpServer implements McpServer {
  readonly name = "lowq-context";

  constructor(
    private readonly retriever: ContextRetriever,
    private readonly graph: GraphEngine,
  ) {}

  listTools(): McpToolDef[] {
    return [
      {
        name: "context_search",
        description:
          "Semantic + graph search over the current project. Returns the most relevant " +
          "code symbols (functions, classes, routes, tables) for a natural-language query.",
        inputSchema: {
          type: "object",
          properties: {
            query: { type: "string" },
            limit: { type: "number", default: 16 },
          },
          required: ["query"],
        },
      },
      {
        name: "context_neighbors",
        description:
          "Given a node id from context_search, return what it connects to (calls, imports, " +
          "references, defines, tests) up to N hops — the local subgraph around it.",
        inputSchema: {
          type: "object",
          properties: {
            nodeId: { type: "string" },
            hops: { type: "number", default: 2 },
          },
          required: ["nodeId"],
        },
      },
    ];
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    switch (name) {
      case "context_search": {
        const ranked = await this.retriever.retrieve(String(args.query), {
          limit: typeof args.limit === "number" ? args.limit : 16,
        });
        return ranked.map((r) => ({
          id: r.node.id,
          kind: r.node.kind,
          name: r.node.name,
          path: r.node.path,
          lines: r.node.startLine ? [r.node.startLine, r.node.endLine] : undefined,
          score: Number(r.score.toFixed(3)),
        }));
      }
      case "context_neighbors": {
        const hops = typeof args.hops === "number" ? args.hops : 2;
        const neighbors = await this.graph.neighborhood([String(args.nodeId)], hops);
        const nodes = await this.graph.getNodes(neighbors.map((n) => n.id));
        const hopById = new Map(neighbors.map((n) => [n.id, n.hop]));
        return nodes.map((n) => ({
          id: n.id,
          kind: n.kind,
          name: n.name,
          path: n.path,
          hop: hopById.get(n.id) ?? 0,
        }));
      }
      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  }

  /** Build the MCP server with our tool handlers wired in (no transport attached yet). */
  buildServer(): Server {
    const server = new Server(
      { name: this.name, version: "0.1.0" },
      { capabilities: { tools: {} } },
    );

    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: this.listTools().map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      })),
    }));

    server.setRequestHandler(CallToolRequestSchema, async (req) => {
      const result = await this.callTool(req.params.name, req.params.arguments ?? {});
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    });

    return server;
  }

  /** Serve over a transport — stdio by default (this is `lowq mcp context-graph`). */
  async start(transport: Transport = new StdioServerTransport()): Promise<void> {
    await this.buildServer().connect(transport);
  }
}

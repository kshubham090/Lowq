/**
 * @lowq/agentic-core
 *
 * The Agentic Core is the layer Lowq adds on top of its Code-OSS fork. The fork's
 * Electron main process consumes this package over IPC.
 *
 * Wiring order (see ARCHITECTURE.md §3):
 *   AgentAdapter  →  Orchestrator  →  ContextRetriever  →  CapabilityBus  →  Memory
 */

// Cross-cutting: bring-your-own agent. All AI flows through here.
export * from "./agents/AgentAdapter.js";
// Auto-detected CLI coding agents (Claude Code / Codex) — no API key.
export * from "./agents/CliCodingAgent.js";
export * from "./agents/detect.js";

// The brain: context graph memory.
export * from "./context-graph/GraphEngine.js";
export * from "./context-graph/PgliteDriver.js";
export * from "./context-graph/BundledEmbedder.js";
export * from "./context-graph/TypeScriptParser.js";
export * from "./context-graph/Indexer.js";
export * from "./context-graph/Retriever.js";

// Action: permissioned tools (terminal / git / fs).
export * from "./capabilities/CapabilityBus.js";
export * from "./capabilities/tools.js";

// Coordination.
export * from "./orchestrator/Orchestrator.js";

// MCP: context-graph auto-context + the monetizable MCP marketplace.
export * from "./mcp/ContextGraphServer.js";
export * from "./mcp/McpManager.js";
export * from "./mcp/McpRegistry.js";

// Persistence + features.
export * from "./memory/MemoryStore.js";
export * from "./data-plane/LocalDataPlane.js";
export * from "./skills/SkillRegistry.js";

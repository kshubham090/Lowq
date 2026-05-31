/**
 * Bring-Your-Own-Agent (BYO) — the single seam through which ALL AI flows.
 *
 * Chat, code completion, semantic search, error-explain, and embedding for the context
 * graph all call this interface. The IDE ships no model of its own: the user plugs in
 * their provider (Claude Agent SDK, OpenAI, Ollama, ...) and that agent does the work.
 *
 * This is what makes "every search or AI usage is done by the user's own agent" an
 * architectural guarantee rather than a policy — there is no second path.
 */

export interface Message {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  /** Present on role: "tool" — correlates a result with the tool call that produced it. */
  toolCallId?: string;
}

export interface ToolSchema {
  name: string;
  description: string;
  /** JSON Schema for the tool's parameters. */
  parameters: Record<string, unknown>;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface CompletionRequest {
  messages: Message[];
  /** Tools the agent may call this turn (resolved by the CapabilityBus). */
  tools?: ToolSchema[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface CompletionResult {
  text: string;
  /** Tool calls the agent wants executed before continuing. */
  toolCalls: ToolCall[];
  stopReason: "end" | "tool_use" | "max_tokens" | "aborted";
}

/** A streamed delta — text chunk or an emerging tool call. */
export type StreamChunk =
  | { type: "text"; delta: string }
  | { type: "tool_call"; call: ToolCall }
  | { type: "done"; result: CompletionResult };

/**
 * Implemented once per provider. Adapters live in ./adapters (ClaudeAdapter, etc.).
 */
export interface AgentAdapter {
  readonly id: string;
  readonly displayName: string;

  /** One-shot completion. */
  complete(req: CompletionRequest): Promise<CompletionResult>;

  /** Streamed completion. Defaults to wrapping complete() if a provider lacks streaming. */
  stream(req: CompletionRequest): AsyncIterable<StreamChunk>;

  /**
   * Embed text for the context graph. Providers without an embeddings endpoint should
   * delegate to a bundled local embedder (e.g. Ollama) so indexing works offline.
   */
  embed(texts: string[], signal?: AbortSignal): Promise<number[][]>;
}

/** Resolves the active adapter chosen by the user in settings. */
export interface AgentRegistry {
  register(adapter: AgentAdapter): void;
  get(id: string): AgentAdapter | undefined;
  /** The adapter selected as active in settings; throws if none configured. */
  active(): AgentAdapter;
  list(): AgentAdapter[];
}

export class InMemoryAgentRegistry implements AgentRegistry {
  private readonly adapters = new Map<string, AgentAdapter>();
  private activeId?: string;

  register(adapter: AgentAdapter): void {
    this.adapters.set(adapter.id, adapter);
    this.activeId ??= adapter.id;
  }

  setActive(id: string): void {
    if (!this.adapters.has(id)) throw new Error(`Unknown agent adapter: ${id}`);
    this.activeId = id;
  }

  get(id: string): AgentAdapter | undefined {
    return this.adapters.get(id);
  }

  active(): AgentAdapter {
    const adapter = this.activeId ? this.adapters.get(this.activeId) : undefined;
    if (!adapter) throw new Error("No active agent adapter configured. Connect one in settings.");
    return adapter;
  }

  list(): AgentAdapter[] {
    return [...this.adapters.values()];
  }
}

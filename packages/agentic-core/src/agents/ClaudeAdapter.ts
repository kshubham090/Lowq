import Anthropic from "@anthropic-ai/sdk";
import type {
  AgentAdapter,
  CompletionRequest,
  CompletionResult,
  Message,
  StreamChunk,
  ToolCall,
} from "./AgentAdapter.js";

/**
 * Reference adapter wrapping the Anthropic SDK (the BYO seam — ALL AI flows through here).
 *
 * The user supplies the API key; Lowq embeds none. `embed()` delegates to a bundled local
 * embedder because Anthropic exposes no embeddings endpoint, so the context graph can index
 * offline.
 *
 * Tool-loop fidelity note: the Orchestrator currently stores assistant turns as plain text.
 * For a fully faithful multi-turn tool loop, assistant turns must replay their `tool_use`
 * blocks so `tool_result` messages can reference them. The single-shot chat path (no tools)
 * is exact today; the richer replay lands with the Capability Bus work in Phase 3.
 */
export interface ClaudeAdapterOptions {
  apiKey: string;
  model?: string;
  maxTokens?: number;
  /** Fallback embedder, since Anthropic has no embeddings endpoint. */
  embedder?: (texts: string[], signal?: AbortSignal) => Promise<number[][]>;
}

const DEFAULT_MODEL = "claude-opus-4-8";

export class ClaudeAdapter implements AgentAdapter {
  readonly id = "claude";
  readonly displayName = "Claude (Anthropic)";

  private readonly client: Anthropic;
  private readonly model: string;
  private readonly maxTokens: number;

  constructor(private readonly opts: ClaudeAdapterOptions) {
    this.client = new Anthropic({ apiKey: opts.apiKey });
    this.model = opts.model ?? DEFAULT_MODEL;
    this.maxTokens = opts.maxTokens ?? 4096;
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    const { system, messages } = splitMessages(req.messages);
    const res = await this.client.messages.create(
      {
        model: this.model,
        max_tokens: req.maxTokens ?? this.maxTokens,
        ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
        ...(system ? { system } : {}),
        messages,
        ...(req.tools && req.tools.length > 0 ? { tools: toAnthropicTools(req.tools) } : {}),
      },
      { signal: req.signal },
    );

    return buildResult(res.content, res.stop_reason);
  }

  async *stream(req: CompletionRequest): AsyncIterable<StreamChunk> {
    const { system, messages } = splitMessages(req.messages);
    const stream = this.client.messages.stream(
      {
        model: this.model,
        max_tokens: req.maxTokens ?? this.maxTokens,
        ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
        ...(system ? { system } : {}),
        messages,
        ...(req.tools && req.tools.length > 0 ? { tools: toAnthropicTools(req.tools) } : {}),
      },
      { signal: req.signal },
    );

    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        yield { type: "text", delta: event.delta.text };
      }
    }

    const final = await stream.finalMessage();
    const result = buildResult(final.content, final.stop_reason);
    for (const call of result.toolCalls) {
      yield { type: "tool_call", call };
    }
    yield { type: "done", result };
  }

  async embed(texts: string[], signal?: AbortSignal): Promise<number[][]> {
    if (!this.opts.embedder) {
      throw new Error(
        "Claude has no embeddings endpoint — configure a local embedder (e.g. Ollama).",
      );
    }
    return this.opts.embedder(texts, signal);
  }
}

/** Pull system messages out as a single string; map the rest to Anthropic turns. */
function splitMessages(messages: Message[]): {
  system: string;
  messages: Anthropic.MessageParam[];
} {
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");

  const conv: Anthropic.MessageParam[] = [];
  for (const m of messages) {
    if (m.role === "system") continue;
    if (m.role === "tool") {
      conv.push({
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: m.toolCallId ?? "", content: m.content },
        ],
      });
    } else {
      conv.push({ role: m.role, content: m.content });
    }
  }
  return { system, messages: conv };
}

function toAnthropicTools(tools: NonNullable<CompletionRequest["tools"]>): Anthropic.Tool[] {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.parameters as Anthropic.Tool.InputSchema,
  }));
}

function buildResult(
  content: Anthropic.ContentBlock[],
  stopReason: Anthropic.Message["stop_reason"],
): CompletionResult {
  let text = "";
  const toolCalls: ToolCall[] = [];
  for (const block of content) {
    if (block.type === "text") {
      text += block.text;
    } else if (block.type === "tool_use") {
      toolCalls.push({
        id: block.id,
        name: block.name,
        arguments: (block.input ?? {}) as Record<string, unknown>,
      });
    }
  }
  return { text, toolCalls, stopReason: mapStopReason(stopReason) };
}

function mapStopReason(
  reason: Anthropic.Message["stop_reason"],
): CompletionResult["stopReason"] {
  switch (reason) {
    case "tool_use":
      return "tool_use";
    case "max_tokens":
      return "max_tokens";
    default:
      return "end";
  }
}

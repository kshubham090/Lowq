import type { AgentAdapter } from "../agents/AgentAdapter.js";
import type { GraphEngine, GraphEdge, GraphNode } from "./GraphEngine.js";

/**
 * Indexer — turns source files into graph nodes/edges + embeddings.
 *
 * INCREMENTAL BY DESIGN (ARCHITECTURE.md §2): on a file change we re-index only that file
 * and its edge-neighbors. There is no full re-index after the first startup pass.
 *
 * The parse step uses tree-sitter (the same parse that feeds syntax highlighting), so we
 * pay for parsing once. Embeddings go through the BYO AgentAdapter.embed().
 */

export interface ParsedSymbol {
  kind: GraphNode["kind"];
  name: string;
  startLine: number;
  endLine: number;
  /** Source slice used for the embedding (code + leading docstring/comment). */
  text: string;
}

export interface ParsedFile {
  path: string;
  symbols: ParsedSymbol[];
  /** Relations discovered during parse, as (fromSymbol, toSymbolRef, type). */
  relations: { from: string; to: string; type: GraphEdge["type"] }[];
}

/** Implemented with web-tree-sitter; stubbed here. */
export interface TreeSitterParser {
  parse(path: string, source: string): Promise<ParsedFile>;
}

function nodeId(kind: string, path: string, name: string): string {
  // Stable id; replace with a real hash (e.g. xxhash) in Phase 2.
  return `${kind}:${path}#${name}`;
}

export class Indexer {
  constructor(
    private readonly graph: GraphEngine,
    private readonly parser: TreeSitterParser,
    private readonly agent: AgentAdapter,
  ) {}

  /** Re-index a single file. Call from the file-watcher debounce. */
  async indexFile(path: string, source: string, signal?: AbortSignal): Promise<void> {
    const parsed = await this.parser.parse(path, source);

    // Replace the file's nodes wholesale — simplest correct invalidation.
    await this.graph.deleteByPath(path);

    const fileId = nodeId("file", path, path);
    await this.graph.upsertNode({
      id: fileId, kind: "file", name: path, path, contentHash: hash(source),
    });

    const symbolIds = new Map<string, string>();
    const toEmbed: { id: string; text: string }[] = [];

    for (const sym of parsed.symbols) {
      const id = nodeId(sym.kind, path, sym.name);
      symbolIds.set(sym.name, id);
      await this.graph.upsertNode({
        id, kind: sym.kind, name: sym.name, path,
        startLine: sym.startLine, endLine: sym.endLine, contentHash: hash(sym.text),
      });
      await this.graph.upsertEdge({ src: fileId, dst: id, type: "defines" });
      toEmbed.push({ id, text: sym.text });
    }

    for (const rel of parsed.relations) {
      const src = symbolIds.get(rel.from);
      const dst = symbolIds.get(rel.to) ?? nodeId("function", path, rel.to);
      if (src) await this.graph.upsertEdge({ src, dst, type: rel.type });
    }

    // Batch embed through the user's own agent.
    if (toEmbed.length > 0) {
      const vecs = await this.agent.embed(toEmbed.map((e) => e.text), signal);
      await Promise.all(toEmbed.map((e, i) => this.graph.setEmbedding(e.id, vecs[i]!)));
    }
  }

  /** Initial pass over a project; runs in a worker thread so the UI never blocks. */
  async indexProject(files: { path: string; source: string }[], signal?: AbortSignal): Promise<void> {
    for (const f of files) {
      if (signal?.aborted) return;
      await this.indexFile(f.path, f.source, signal);
    }
  }
}

function hash(s: string): string {
  // Placeholder; swap for xxhash/blake3 in Phase 2.
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
}

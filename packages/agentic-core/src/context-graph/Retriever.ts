import type { AgentAdapter } from "../agents/AgentAdapter.js";
import type { GraphEngine, GraphNode } from "./GraphEngine.js";

/**
 * Retriever — hybrid context retrieval (ARCHITECTURE.md §3).
 *
 *   1. Embed the query (via the user's agent).
 *   2. Vector search for the most relevant seed nodes.
 *   3. Expand k hops through the graph to pull in connected context.
 *   4. Rank: seeds by similarity, neighbors decayed by hop distance.
 *
 * The result is a ranked context bundle handed to the Orchestrator.
 */

export interface RetrievalOptions {
  /** How many vector seeds to start from. */
  topK?: number;
  /** Graph expansion depth from each seed. */
  maxHops?: number;
  /** Final bundle size after ranking. */
  limit?: number;
}

export interface RankedContext {
  node: GraphNode;
  score: number;
  /** 0 = vector seed, >0 = pulled in via graph traversal. */
  hop: number;
}

/**
 * The Orchestrator depends on this interface, not the concrete class — so it can run
 * against a no-op retriever before the context graph exists (Phase 1), then swap in the
 * real graph-backed Retriever (Phase 2) with no orchestrator change.
 */
export interface ContextRetriever {
  retrieve(query: string, opts?: RetrievalOptions): Promise<RankedContext[]>;
}

export class Retriever implements ContextRetriever {
  constructor(
    private readonly graph: GraphEngine,
    private readonly agent: AgentAdapter,
  ) {}

  async retrieve(query: string, opts: RetrievalOptions = {}): Promise<RankedContext[]> {
    const topK = opts.topK ?? 12;
    const maxHops = opts.maxHops ?? 2;
    const limit = opts.limit ?? 24;

    const [queryVec] = await this.agent.embed([query]);
    const seeds = await this.graph.vectorSearch(queryVec!, topK);
    const seedScore = new Map(seeds.map((s) => [s.id, 1 - s.distance]));

    const neighbors = await this.graph.neighborhood([...seedScore.keys()], maxHops);

    // Score: seeds keep similarity; neighbors decay by hop.
    const scored = new Map<string, { score: number; hop: number }>();
    for (const n of neighbors) {
      const base = seedScore.get(n.id) ?? 0.5; // graph-only hits get a neutral base
      const score = base * Math.pow(0.6, n.hop);
      scored.set(n.id, { score, hop: n.hop });
    }

    const ranked = [...scored.entries()].sort((a, b) => b[1].score - a[1].score).slice(0, limit);
    const nodes = await this.graph.getNodes(ranked.map(([id]) => id));
    const byId = new Map(nodes.map((n) => [n.id, n]));

    return ranked
      .map(([id, meta]) => {
        const node = byId.get(id);
        return node ? { node, score: meta.score, hop: meta.hop } : undefined;
      })
      .filter((x): x is RankedContext => x !== undefined);
  }
}

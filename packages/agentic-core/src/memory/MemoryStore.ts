/**
 * MemoryStore — persistent agent memory (the write-back step in ARCHITECTURE.md §3).
 *
 * Decisions, summaries, and learned facts about THIS project, embedded and recalled by
 * similarity. Stored in the Brain DB alongside the context graph. This is what lets the
 * agent get smarter about the project over time and power the startup "what changed"
 * briefing.
 *
 * Phase 1 stub — back with the same PGlite + pgvector instance as the context graph.
 */

export interface MemoryRecord {
  id: string;
  text: string;
  createdAt: number;
}

export interface MemoryStore {
  /** Persist a fact/decision/summary. */
  remember(topic: string, text: string): Promise<void>;
  /** Recall the most relevant prior memories for a query. */
  recall(query: string, limit?: number): Promise<string[]>;
}

/** Trivial in-memory implementation for Phase 1 wiring/tests. */
export class InMemoryMemoryStore implements MemoryStore {
  private readonly records: MemoryRecord[] = [];

  async remember(topic: string, text: string): Promise<void> {
    this.records.push({ id: `${Date.now()}`, text: `${topic}: ${text}`, createdAt: Date.now() });
  }

  async recall(query: string, limit = 5): Promise<string[]> {
    // Naive substring relevance until the pgvector-backed store lands.
    const q = query.toLowerCase();
    return this.records
      .filter((r) => r.text.toLowerCase().includes(q))
      .slice(-limit)
      .map((r) => r.text);
  }
}

/**
 * GraphEngine — persistence + query surface over the Brain DB (PGlite + pgvector).
 *
 * Owns the node/edge/embedding tables (see schema.sql). Both the Indexer (writes) and the
 * Retriever (reads) go through this. Backed by PGlite so it runs in-process with no Docker.
 */

export type NodeKind =
  | "file" | "function" | "class" | "route" | "table" | "env" | "doc" | "commit";

export type EdgeType =
  | "calls" | "imports" | "references" | "defines" | "tests" | "deploys_to";

export interface GraphNode {
  id: string;
  kind: NodeKind;
  name: string;
  path?: string;
  startLine?: number;
  endLine?: number;
  summary?: string;
  contentHash: string;
}

export interface GraphEdge {
  src: string;
  dst: string;
  type: EdgeType;
}

/** Minimal query surface implemented over PGlite. */
export interface SqlDriver {
  exec(sql: string): Promise<void>;
  query<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<T[]>;
}

export class GraphEngine {
  constructor(private readonly db: SqlDriver) {}

  /** Run schema.sql once at startup. */
  async migrate(schemaSql: string): Promise<void> {
    await this.db.exec(schemaSql);
  }

  async upsertNode(node: GraphNode): Promise<void> {
    await this.db.query(
      `INSERT INTO node (id, kind, name, path, start_line, end_line, summary, content_hash, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now())
       ON CONFLICT (id) DO UPDATE SET
         kind=EXCLUDED.kind, name=EXCLUDED.name, path=EXCLUDED.path,
         start_line=EXCLUDED.start_line, end_line=EXCLUDED.end_line,
         summary=COALESCE(EXCLUDED.summary, node.summary),
         content_hash=EXCLUDED.content_hash, updated_at=now()`,
      [node.id, node.kind, node.name, node.path ?? null, node.startLine ?? null,
       node.endLine ?? null, node.summary ?? null, node.contentHash],
    );
  }

  async upsertEdge(edge: GraphEdge): Promise<void> {
    await this.db.query(
      `INSERT INTO edge (src, dst, type) VALUES ($1,$2,$3)
       ON CONFLICT (src, dst, type) DO NOTHING`,
      [edge.src, edge.dst, edge.type],
    );
  }

  async setEmbedding(nodeId: string, vec: number[]): Promise<void> {
    await this.db.query(
      `INSERT INTO embedding (node_id, vec) VALUES ($1, $2::vector)
       ON CONFLICT (node_id) DO UPDATE SET vec = EXCLUDED.vec`,
      [nodeId, JSON.stringify(vec)],
    );
  }

  /** Remove a file's nodes (cascades to edges + embeddings) before re-indexing it. */
  async deleteByPath(path: string): Promise<void> {
    await this.db.query(`DELETE FROM node WHERE path = $1`, [path]);
  }

  /** Top-k nearest nodes by cosine distance. */
  async vectorSearch(queryVec: number[], k: number): Promise<{ id: string; distance: number }[]> {
    return this.db.query<{ id: string; distance: number }>(
      `SELECT node_id AS id, vec <=> $1::vector AS distance
       FROM embedding ORDER BY vec <=> $1::vector LIMIT $2`,
      [JSON.stringify(queryVec), k],
    );
  }

  /** k-hop graph expansion from seed nodes. */
  async neighborhood(seedIds: string[], maxHops: number): Promise<{ id: string; hop: number }[]> {
    return this.db.query<{ id: string; hop: number }>(
      `SELECT id, hop FROM neighborhood($1, $2)`,
      [seedIds, maxHops],
    );
  }

  async getNodes(ids: string[]): Promise<GraphNode[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT id, kind, name, path, start_line, end_line, summary, content_hash
       FROM node WHERE id = ANY($1)`,
      [ids],
    );
    return rows.map((r) => ({
      id: r.id as string,
      kind: r.kind as NodeKind,
      name: r.name as string,
      path: (r.path as string) ?? undefined,
      startLine: (r.start_line as number) ?? undefined,
      endLine: (r.end_line as number) ?? undefined,
      summary: (r.summary as string) ?? undefined,
      contentHash: r.content_hash as string,
    }));
  }
}

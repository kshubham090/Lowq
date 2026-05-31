/**
 * Context Graph schema for the "Brain DB" (PGlite + pgvector), see ARCHITECTURE.md §2.
 * This is the IDE's internal memory, NOT the user's Local Data Plane.
 *
 * Kept as a TS string (not a loose .sql file) so it survives compilation to `dist` with no
 * copy step. `GraphEngine.migrate(schemaSql)` runs it once at startup.
 */
export const schemaSql = /* sql */ `
CREATE EXTENSION IF NOT EXISTS vector;

-- A node is any addressable unit of the project.
CREATE TABLE IF NOT EXISTS node (
  id          TEXT PRIMARY KEY,                  -- stable hash of (kind, path, symbol)
  kind        TEXT NOT NULL,                      -- file | function | class | route | table | env | doc | commit
  name        TEXT NOT NULL,
  path        TEXT,                               -- source file, if any
  start_line  INTEGER,
  end_line    INTEGER,
  summary     TEXT,                               -- agent-generated, optional
  content_hash TEXT NOT NULL,                     -- to detect staleness on re-index
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS node_kind_idx ON node (kind);
CREATE INDEX IF NOT EXISTS node_path_idx ON node (path);

-- Typed, directed edges. "connects everything to every node."
CREATE TABLE IF NOT EXISTS edge (
  src   TEXT NOT NULL REFERENCES node(id) ON DELETE CASCADE,
  dst   TEXT NOT NULL REFERENCES node(id) ON DELETE CASCADE,
  type  TEXT NOT NULL,                             -- calls | imports | references | defines | tests | deploys_to
  PRIMARY KEY (src, dst, type)
);

CREATE INDEX IF NOT EXISTS edge_src_idx ON edge (src);
CREATE INDEX IF NOT EXISTS edge_dst_idx ON edge (dst);

-- One embedding per node (code + docstring). Dimension matches the bundled embedder:
-- transformers.js all-MiniLM-L6-v2 -> 384 dims. Keep in sync with BundledEmbedder.DIM.
CREATE TABLE IF NOT EXISTS embedding (
  node_id TEXT PRIMARY KEY REFERENCES node(id) ON DELETE CASCADE,
  vec     vector(384) NOT NULL
);

CREATE INDEX IF NOT EXISTS embedding_vec_idx
  ON embedding USING hnsw (vec vector_cosine_ops);

-- k-hop neighborhood of a set of seed nodes (used by hybrid retrieval).
CREATE OR REPLACE FUNCTION neighborhood(seeds TEXT[], max_hops INT)
RETURNS TABLE (id TEXT, hop INT) AS $$
  WITH RECURSIVE walk(id, hop) AS (
    SELECT unnest(seeds), 0
    UNION
    SELECT e.dst, w.hop + 1
    FROM walk w
    JOIN edge e ON e.src = w.id
    WHERE w.hop < max_hops
  )
  SELECT id, MIN(hop) AS hop FROM walk GROUP BY id;
$$ LANGUAGE sql STABLE;
`;

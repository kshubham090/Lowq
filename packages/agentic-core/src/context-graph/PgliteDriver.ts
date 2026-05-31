import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite/vector";
import type { SqlDriver } from "./GraphEngine.js";

/**
 * PgliteDriver — the Brain DB. Embedded Postgres (PGlite, WASM) + pgvector, in-process, no
 * Docker, no install. Implements the SqlDriver interface GraphEngine expects.
 *
 * Pass a `dataDir` (under `.lowq/`) to persist the context graph across sessions, or omit it
 * for an ephemeral in-memory DB (tests, throwaway indexing).
 */
export class PgliteDriver implements SqlDriver {
  private constructor(private readonly db: PGlite) {}

  static async create(dataDir?: string): Promise<PgliteDriver> {
    const db = await PGlite.create({
      ...(dataDir ? { dataDir } : {}),
      extensions: { vector },
    });
    return new PgliteDriver(db);
  }

  async exec(sql: string): Promise<void> {
    await this.db.exec(sql);
  }

  async query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]> {
    const res = await this.db.query<T>(sql, params as unknown[] | undefined);
    return res.rows;
  }

  async close(): Promise<void> {
    await this.db.close();
  }
}

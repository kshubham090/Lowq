/**
 * LocalDataPlane — the "Local Supabase" (ARCHITECTURE.md §2, pillar 3).
 *
 * An embedded, Supabase-API-compatible backend the user builds their product against, with
 * zero subscription and zero Docker. Backed by PGlite (Postgres in WASM). A project built
 * against this deploys to real Supabase by swapping the connection string.
 *
 * NOTE: this is the USER'S database — entirely separate from the Brain DB that holds the
 * context graph and agent memory.
 *
 * Phase 4 stub.
 */

export interface DataPlaneConfig {
  /** On-disk location for the embedded Postgres data (under .lowq-data/). */
  dataDir: string;
  /** Local port for the auto-generated REST/GraphQL API. */
  apiPort?: number;
}

export interface DataPlaneStatus {
  running: boolean;
  /** supabase-js-compatible base URL when running. */
  url?: string;
  /** Local anon key for the auth emulator. */
  anonKey?: string;
}

export class LocalDataPlane {
  constructor(private readonly config: DataPlaneConfig) {}

  /** Boot PGlite + REST/auth/storage/realtime emulators. */
  async start(): Promise<DataPlaneStatus> {
    throw new Error("LocalDataPlane.start not implemented (Phase 4): boot PGlite + emulators");
  }

  async stop(): Promise<void> {
    throw new Error("LocalDataPlane.stop not implemented (Phase 4)");
  }

  /** Apply a SQL migration to the user's schema. */
  async migrate(_sql: string): Promise<void> {
    throw new Error("LocalDataPlane.migrate not implemented (Phase 4)");
  }

  /** Export schema + data for promotion to a hosted Supabase project. */
  async export(): Promise<string> {
    throw new Error("LocalDataPlane.export not implemented (Phase 4)");
  }
}

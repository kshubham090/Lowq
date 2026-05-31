/**
 * SkillRegistry — client for the agentic Skills marketplace (ARCHITECTURE.md §2, pillar 7).
 *
 * A skill is a capability package: manifest + instructions + optional tools/scripts. The
 * registry service ranks by daily install/usage telemetry ("top skills today"), is fully
 * searchable, and lets anyone publish. Extensions (VS Code .vsix) come from Open VSX and are
 * handled separately by the fork's extension host.
 *
 * Phase 5 stub.
 */

export interface SkillManifest {
  id: string;
  name: string;
  description: string;
  version: string;
  author: string;
  /** Tags used for search + categorisation. */
  tags: string[];
  /** True if the skill ships executable scripts (requires sandboxing before install). */
  hasScripts: boolean;
}

export interface SkillRanking extends SkillManifest {
  /** Installs in the trailing 24h — drives the "top today" board. */
  installsToday: number;
  trendRank: number;
}

export interface SkillRegistry {
  /** Search the public registry. */
  search(query: string, limit?: number): Promise<SkillManifest[]>;
  /** Today's most-installed skills (refreshed daily). */
  trending(limit?: number): Promise<SkillRanking[]>;
  /** Download + install into the workspace's .lowq/skills (sandboxed if hasScripts). */
  install(id: string): Promise<void>;
  /** Publish a local skill to the public registry. */
  publish(manifest: SkillManifest, bundlePath: string): Promise<void>;
}

export class HttpSkillRegistry implements SkillRegistry {
  constructor(private readonly baseUrl: string) {}

  async search(_query: string, _limit = 25): Promise<SkillManifest[]> {
    throw new Error("HttpSkillRegistry.search not implemented (Phase 5)");
  }
  async trending(_limit = 25): Promise<SkillRanking[]> {
    throw new Error("HttpSkillRegistry.trending not implemented (Phase 5)");
  }
  async install(_id: string): Promise<void> {
    throw new Error("HttpSkillRegistry.install not implemented (Phase 5)");
  }
  async publish(_manifest: SkillManifest, _bundlePath: string): Promise<void> {
    throw new Error("HttpSkillRegistry.publish not implemented (Phase 5)");
  }
}

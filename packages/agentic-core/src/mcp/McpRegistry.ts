import type { McpManager, McpServerConfig } from "./McpManager.js";

/**
 * McpRegistry — the MCP Marketplace. Discover MCP servers, install them into the active
 * agent, build your own from a template, and MONETIZE them.
 *
 * This is a revenue line, not just a directory:
 *   - Publishers list free, one-time, subscription, or usage-priced servers.
 *   - Lowq processes payment, takes a platform fee, and pays out the rest to the publisher.
 *   - Daily usage telemetry powers a "trending" board (discovery → installs → revenue).
 *
 * Phase 5 stub for transport; the types pin down the monetization model now.
 */

export type PricingModel = "free" | "one_time" | "subscription" | "usage";

export interface McpPricing {
  model: PricingModel;
  /** Price in cents. For "usage" this is the per-1k-calls rate; ignored when "free". */
  priceCents: number;
  /** Billing period for subscriptions. */
  period?: "monthly" | "yearly";
  currency: string; // ISO 4217, e.g. "USD"
}

export interface McpListing {
  id: string;
  name: string;
  description: string;
  publisher: string;
  version: string;
  tags: string[];
  pricing: McpPricing;
  /** How Lowq runs the server once installed/licensed. */
  config: McpServerConfig;
  /** True if the server runs publisher-hosted (remote) vs. locally spawned. */
  remote: boolean;
}

export interface McpTrending extends McpListing {
  installsToday: number;
  activeInstalls: number;
  rating: number; // 0..5
  trendRank: number;
}

/** Result of a purchase/subscribe — a license token the agent presents to the server. */
export interface McpLicense {
  listingId: string;
  licenseKey: string;
  expiresAt?: number;
}

/** Publisher-side earnings view. */
export interface PublisherEarnings {
  publisher: string;
  grossCents: number;
  /** Lowq's platform fee, in basis points (e.g. 2000 = 20%). */
  platformFeeBps: number;
  netCents: number;
  payoutPending: boolean;
}

export interface McpRegistry {
  search(query: string, limit?: number): Promise<McpListing[]>;
  trending(limit?: number): Promise<McpTrending[]>;

  /** Pay for (if needed) and install a server into the active agent via McpManager. */
  install(id: string): Promise<McpLicense>;
  uninstall(id: string): Promise<void>;

  /** Author flow: scaffold + publish a new MCP server with a pricing model. */
  publish(listing: Omit<McpListing, "id">, bundlePath: string): Promise<McpListing>;

  /** Monetization. */
  purchase(id: string): Promise<McpLicense>;
  subscribe(id: string): Promise<McpLicense>;
  earnings(publisher: string): Promise<PublisherEarnings>;
}

/** Platform fee Lowq retains on paid MCP servers (and skills). 20%. */
export const PLATFORM_FEE_BPS = 2000;

export function computePayout(grossCents: number, feeBps = PLATFORM_FEE_BPS): {
  feeCents: number;
  netCents: number;
} {
  const feeCents = Math.round((grossCents * feeBps) / 10_000);
  return { feeCents, netCents: grossCents - feeCents };
}

export class HttpMcpRegistry implements McpRegistry {
  constructor(
    private readonly baseUrl: string,
    private readonly mcp: McpManager,
  ) {}

  async search(_query: string, _limit = 25): Promise<McpListing[]> {
    throw new Error("HttpMcpRegistry.search not implemented (Phase 5)");
  }
  async trending(_limit = 25): Promise<McpTrending[]> {
    throw new Error("HttpMcpRegistry.trending not implemented (Phase 5)");
  }
  async install(_id: string): Promise<McpLicense> {
    // Phase 5: resolve listing → purchase/subscribe if paid → this.mcp.addServer(...) → license.
    throw new Error("HttpMcpRegistry.install not implemented (Phase 5)");
  }
  async uninstall(_id: string): Promise<void> {
    throw new Error("HttpMcpRegistry.uninstall not implemented (Phase 5)");
  }
  async publish(_listing: Omit<McpListing, "id">, _bundlePath: string): Promise<McpListing> {
    throw new Error("HttpMcpRegistry.publish not implemented (Phase 5)");
  }
  async purchase(_id: string): Promise<McpLicense> {
    throw new Error("HttpMcpRegistry.purchase not implemented (Phase 5)");
  }
  async subscribe(_id: string): Promise<McpLicense> {
    throw new Error("HttpMcpRegistry.subscribe not implemented (Phase 5)");
  }
  async earnings(_publisher: string): Promise<PublisherEarnings> {
    throw new Error("HttpMcpRegistry.earnings not implemented (Phase 5)");
  }
}

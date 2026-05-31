# Lowq

An **AI-agentic-first IDE** — a Code-OSS fork with an Agentic Core grafted in.

- 🧠 **Context Graph Memory** — every project is a connected knowledge graph; agents retrieve
  from it instead of blindly grepping.
- 🔌 **Bring-Your-Own-Agent** — all AI (chat, search, completion, error-explain) routes
  through *your* coding agent. The IDE ships no model.
- 🗄️ **Local Supabase** — an embedded, Supabase-compatible Postgres data plane. Dev for free,
  deploy unchanged.
- 🛠️ **Agentic Skills marketplace** — searchable, daily-ranked capability packages anyone can
  publish.
- 💻 Terminal + Git exposed as permissioned agent tools.
- 🚀 Production language support (TS, Python, Go, Rust, Java) with lint/format/test on by default.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the full design.

## Status

**Phase 2 complete** — the context graph is real and working:
- PGlite (embedded Postgres) + pgvector as the in-process Brain DB
- TypeScript compiler API parses TS/JS into a typed node/edge graph
- In-process embeddings (transformers.js all-MiniLM-L6-v2, 384d) — key-free, offline
- Hybrid retrieval (vector similarity + k-hop graph traversal)
- The graph is served to the coding agent as an MCP server over the MCP SDK

## Getting started

```bash
npm install

# from packages/agentic-core:
npm run doctor                       # show which coding agent was auto-detected
npm run index ./src "auth and login" # index a folder, run a semantic search
```

## Layout

```
packages/agentic-core/src/
  agents/        BYO AgentAdapter interface + adapters
  orchestrator/  task decomposition + tool selection
  context-graph/ indexer · graph engine · retriever · schema
  capabilities/  terminal · git · fs tools + permissioned bus
  data-plane/    Local Supabase (PGlite) wrapper
  skills/        skill registry client
  memory/        persistent agent memory
```

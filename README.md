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

Phase 0/1 scaffold. The `packages/agentic-core` workspace contains the typed skeleton of the
Agentic Core. The Code-OSS fork is added separately in Phase 0.

## Getting started (scaffold)

```bash
npm install
npm run build --workspace=@lowq/agentic-core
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

# Lowq — Architecture

> An AI-agentic-first IDE. A Code-OSS fork with an **Agentic Core** grafted in: every
> project carries a connected context-graph memory, ships with a local Supabase-compatible
> data plane, and routes **all** AI through the user's own bring-your-own (BYO) coding agent.

---

## 0. Founding decision

We **fork Code-OSS** (the MIT-licensed core of VS Code) rather than build an editor from
scratch — the same path Cursor and Windsurf took. This gives us, on day one: the editor
buffer, Language Server Protocol (LSP) host, Debug Adapter Protocol (DAP), terminal
(xterm.js), file watcher, and the entire VS Code extension model. Our engineering goes
into the *agentic differentiators*, not into reinventing an editor.

The product model:

```
VS Code shell  +  Agentic Core layer  =  Lowq
```

---

## 1. High-level architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│                         RENDERER (Electron UI)                          │
│  Editor (Monaco) │ Terminal (xterm) │ Agent Panel │ Graph View │ DB UI  │
└───────────────┬──────────────────────────────────────────────────────┘
                │ IPC
┌───────────────▼──────────────────────────────────────────────────────┐
│                      AGENTIC CORE (Node main process)                │
│                                                                      │
│  ┌──────────────┐  ┌──────────────────┐  ┌─────────────────────────┐ │
│  │ Agent        │  │ Context Graph    │  │ Tool / Capability Bus   │ │
│  │ Orchestrator │◄─┤Engine (the brain)│◄─┤ (terminal, git, FS, db) │ │
│  └──────┬───────┘  └────────┬─────────┘  └───────────┬─────────────┘  │
│         │                   │                        │                │
│  ┌──────▼───────┐  ┌────────▼─────────┐  ┌───────────▼─────────────┐  │
│  │ BYO-Agent     │  │ Indexer Pipeline  │  │ Skills/Extension Host   │  │
│  │ Adapter Layer │  │ (tree-sitter+embed)│  │ (VSIX + Skill registry)│  │
│  └──────────────┘  └────────┬─────────┘  └─────────────────────────┘  │
│                             │                                          │
│  ┌──────────────────────────▼───────────────────────────────────────┐ │
│  │           LOCAL DATA PLANE  ("Local Supabase")                     │ │
│  │  Embedded Postgres (PGlite) │ pgvector │ PostgREST │ Auth │ Storage│ │
│  └────────────────────────────────────────────────────────────────── │ │
└──────────────────────────────────────────────────────────────────────┘
```

### Two databases — never conflate them

| DB | Purpose | User-managed? |
|----|---------|---------------|
| **Brain DB** | Context graph, embeddings, agent memory. Lives in `.lowq/`. | No — internal. |
| **Local Data Plane** | The Supabase-compatible database the user *builds their product against*. | Yes — it's a shipped feature. |

Both happen to be Postgres (PGlite), but they are isolated instances with different schemas
and lifecycles.

---

## 2. The seven pillars

### Pillar 1 — Production-grade language support
- **LSP** for IntelliSense / refactors: TypeScript, Python (Pyright), Go (gopls),
  Rust (rust-analyzer), Java.
- **DAP** for debugging.
- **tree-sitter** for incremental parsing — one parse feeds both syntax highlighting *and*
  the context graph.
- A default profile ships with the right LSPs + ESLint/Ruff/etc. enabled, so
  "syntax recommendation + error detection by default" requires zero user setup.
- Curated production scaffolds: Next.js, FastAPI, Express, Vite — pre-wired with lint,
  format, tests, and CI templates.

### Pillar 2 — Context Graph Memory (core differentiator)
A typed **code knowledge graph**. Nodes: file, function, class, route, DB table, env var,
doc, commit. Edges: `calls`, `imports`, `references`, `defines`, `tests`, `deploys-to`.

```
Ingest:  file change → tree-sitter parse → extract symbols & relations
         → embed (code + docstring) → upsert nodes/edges → store vectors (pgvector)
         → invalidate dependents

Query:   intent → hybrid retrieval (vector similarity + k-hop graph traversal)
         → ranked context bundle → agent
```

- **Graph + vectors:** Postgres + `pgvector`. Adjacency via recursive CTEs (upgrade to
  KùzuDB only if true graph queries become a bottleneck).
- **Incremental only:** file watcher re-parses *changed files + edge-neighbors*. Never a
  full re-index after startup.

### Pillar 3 — Local Data Plane ("Local Supabase")
- **PGlite** (Postgres in WASM) or embedded Postgres — in-process, no Docker, no install.
- Auto-generated REST/GraphQL (PostgREST-style), **Auth** emulator, **Storage** (FS-backed
  buckets), **Realtime** (logical replication → websocket).
- **Studio panel** inside the IDE: tables, SQL editor, row editor.
- **Supabase-API-compatible** — a project built locally deploys to real Supabase by
  swapping the connection string. Dev for free, ship unchanged.

### Pillar 4 — "Codex always active" (startup comprehension)
```
open folder → detect project type → load cached graph (.lowq/graph.db)
            → if stale/missing: background incremental index (non-blocking, worker thread)
            → agent loads project summary + recent git context
            → "what changed since you last worked" briefing
```

### Pillar 5 — Terminal (as an agent tool)
xterm.js already exists in the shell. We expose it on the Capability Bus: agent proposes a
command → permission gate (allow / allow-always / deny) → run in a pty → stream output back
into agent context.

### Pillar 6 — Git (as an agent tool)
Structured ops (branch, diff, stage, commit, PR) under the same permission model.
Destructive ops (`push --force`, `reset --hard`) always require explicit confirmation.

### Pillar 7 — Extensions + Skills marketplace (daily-refreshed)
- **Extensions:** consume the **Open VSX** registry — inherit thousands of extensions legally.
- **Skills:** agentic capability packages (manifest + instructions + optional tools/scripts).
  A registry service ranks by **daily install/usage telemetry** ("top skills today"), is
  fully searchable, and lets anyone publish. This is the community moat.

### Pillar 8 — MCP servers: auto-context + a monetizable marketplace
Two halves, one mechanism (the Model Context Protocol):

**Auto-context (the agent knows the project for free).** Lowq runs the context graph as a
local **MCP server** (`lowq-context`, tools `context_search` / `context_neighbors`) and
auto-wires it into the agent's `.mcp.json` on project open. The agent then *pulls* relevant
project context on demand instead of us stuffing prompts — cheaper, always fresh, and the
agent decides what it needs. **The user does nothing.**

**MCP Marketplace (a revenue line).** A searchable, daily-ranked registry of MCP servers:
- **Pick up** servers with one click — Lowq installs them into the active agent via the
  same `.mcp.json` wiring.
- **Build** your own from a template/SDK.
- **Monetize** — list as `free`, `one_time`, `subscription`, or `usage`-priced. Lowq
  processes payment, retains a **20% platform fee** (`PLATFORM_FEE_BPS`), and pays out the
  rest to the publisher. Discovery → installs → usage telemetry → revenue.

> Same monetization model applies to the Skills marketplace (Pillar 7). MCP servers and
> skills are the two community-built, revenue-sharing surfaces.

### Cross-cutting — Bring-Your-Own-Agent (auto-detected, no API key)
Every AI call routes through the **AgentAdapter** interface (`complete`, `stream`, `embed`).

**Lowq holds no model and asks for no API key.** At startup it auto-detects the coding-agent
CLI the user already has installed and signed in — **Claude Code** (`claude`) or **Codex**
(`codex`) — and drives it through their existing subscription. If the binary is on PATH, it
just works; the only time we say anything is when *nothing* is installed (a one-time nudge to
install one, never a blocker).

These CLIs are themselves agents with their own tool loops (terminal, fs, git), so from
Lowq's side they behave as a single-shot `complete()`. Rather than stuff context into the
prompt, Lowq exposes the context graph to them as an **MCP server** (Pillar 8) and auto-wires
it — so the agent gains project context automatically and queries it on demand. Lowq's own
Capability Bus tools are therefore *optional* when a CLI agent is active.

Completion, search, error-explain, and chat all flow through this one path — so "every AI
usage is done by the user's own agent" is enforced *architecturally*, not by policy.

> Embeddings: the coding-agent CLIs don't expose an embeddings endpoint, so the context
> graph uses a **bundled local embedder** (e.g. via Ollama) — also key-free and offline.

---

## 3. End-to-end agentic pipeline

```
 User intent / file event
        │
        ▼
 ┌─────────────────┐
 │ Orchestrator    │  decompose task → pick tools
 └────────┬────────┘
          ▼
 ┌─────────────────┐    hybrid: vector + k-hop graph traversal
 │Context Retrieval│◄── Context Graph + pgvector
 └────────┬────────┘
          ▼
 ┌─────────────────┐
 │ BYO Agent (LLM) │  reason → emit tool calls
 └────────┬────────┘
          ▼
 ┌─────────────────┐    terminal · git · fs · local-db · skills
 │ Capability Bus  │  → permission gate → execute → stream
 └────────┬────────┘
          ▼
 ┌─────────────────┐
 │ Apply + Verify  │  edits → LSP diagnostics → tests → graph re-index
 └────────┬────────┘
          ▼
   Memory write-back  (decisions, summaries → persistent agent memory)
```

The loop closes on itself: every action re-indexes the graph and writes back memory, so the
agent gets smarter about *this* project over time.

---

## 4. Tech stack

| Layer | Choice | Why |
|-------|--------|-----|
| Editor shell | Code-OSS fork (Electron + TS) | Inherit editor, LSP, DAP, terminal, ext host |
| Parsing | TS compiler API (TS/JS) + tree-sitter (other langs) | Accurate AST for the primary language |
| Embeddings | transformers.js all-MiniLM-L6-v2 (384d), in-process | Key-free, offline, no Ollama |
| Graph + vectors | Postgres + pgvector (PGlite) | One engine for brain DB *and* data plane |
| Agent runtime | Auto-detected CLI agents (Claude Code / Codex) | BYO-agent, user's own sub, no key |
| Agent ↔ context | Model Context Protocol (MCP) | Auto-context + monetizable server marketplace |
| Ext / skill / MCP registry | Open VSX + custom Skill & MCP registries | Legal ext ecosystem + revenue-sharing moat |
| Local backend | PGlite + PostgREST + auth/storage emulators | Supabase-compatible, zero-config |

---

## 5. Repository layout

```
Lowq/
├── ARCHITECTURE.md            ← this file (source of truth)
├── README.md
├── package.json               ← npm workspaces root
├── tsconfig.base.json
└── packages/
    └── agentic-core/          ← the layer we add on top of the Code-OSS fork
        └── src/
            ├── agents/        ← AgentAdapter + auto-detected CLI agents (Claude Code/Codex)
            ├── orchestrator/  ← task decomposition + tool selection
            ├── context-graph/ ← indexer, graph engine, retriever, schema
            ├── mcp/           ← context-graph MCP server + manager + monetizable registry
            ├── capabilities/  ← terminal / git / fs tools + permissioned bus
            ├── data-plane/    ← Local Supabase (PGlite) wrapper
            ├── skills/        ← skill registry client
            ├── memory/        ← persistent agent memory
            └── cli/           ← chat + doctor harnesses
```

> The Code-OSS fork itself is a separate large checkout added in **Phase 0**; `agentic-core`
> is consumed by the fork's main process via IPC.

---

## 6. Phased roadmap (de-risked order)

| Phase | Goal | Proves |
|-------|------|--------|
| **0** | Fork & rebrand Code-OSS, strip telemetry, set up release/signing | We can ship a desktop app |
| **1** | BYO-Agent adapter + chat panel (one provider, file context) | The AI path works |
| **2** ✅ | Context Graph (PGlite + pgvector, TS parser, in-process embeddings, hybrid retrieval) + **context-graph MCP server** over the MCP SDK | The core differentiator + auto-context |
| **3** ✅ | Capability Bus: terminal / git / fs as real permissioned tools, risk-gated (safe / mutating / destructive) | Agent can *act* |
| **4** | Local Supabase: embedded Postgres + Studio panel + compatible API | Zero-config backend |
| **5** | Skills **& MCP marketplaces**: registry, daily ranking, search, publish, **payments/payouts** | Community moat + revenue |
| **6** | Polish: startup briefing, default lint profile, multi-LSP curation | Production feel |

Each phase is independently shippable and demoable — never more than ~6 weeks from something
users can touch.

---

## 7. Business model (how Lowq makes money)

The IDE is free and BYO-agent (no model cost to us — the user's own sub pays for inference).
Revenue comes from the marketplaces and hosted convenience:

| Stream | What | Take |
|--------|------|------|
| **MCP marketplace** | Paid MCP servers (one-time / subscription / usage) | **20% platform fee**, 80% to publisher |
| **Skills marketplace** | Paid agentic skills | Same 20 / 80 split |
| **Hosted data plane** | One-click promote Local Supabase → managed hosting | Subscription / usage |
| **Teams** | Shared context graph, SSO, audit, private registries | Per-seat |

The flywheel: free IDE → large install base → publishers list paid MCP servers & skills →
20% of every sale → that revenue funds curation and discovery → more publishers. The
`computePayout()` helper in `mcp/McpRegistry.ts` encodes the split.

---

## 7. Open questions / decisions to revisit

- **Graph store upgrade path:** start Postgres-only; benchmark k-hop traversal before
  considering KùzuDB.
- **Embedding model:** must go through the BYO adapter's `embed()` — but offer a bundled
  local embedder (e.g. via Ollama) so indexing works offline with no key.
- **Skill sandboxing:** skills that ship executable scripts need a sandbox (worker/WASM)
  before the public registry opens.
- **Sync of brain DB:** is `.lowq/` committed, gitignored, or optionally team-shared?
  (Default: gitignored, with an opt-in export.)

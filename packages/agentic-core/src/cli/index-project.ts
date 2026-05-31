/**
 * `lowq index` — Phase 2 end-to-end: index a real folder into the context graph, then run a
 * semantic + graph search through the same MCP tool the agent uses.
 *
 *   npx tsx src/cli/index-project.ts <dir> [query...]
 *
 * Indexes TS/JS into PGlite + pgvector with in-process embeddings, then prints the result of
 * `context_search` — proving the whole pipeline: parse → graph → embed → retrieve → MCP.
 */
import { readFile, readdir } from "node:fs/promises";
import { join, resolve, relative } from "node:path";
import { GraphEngine } from "../context-graph/GraphEngine.js";
import { PgliteDriver } from "../context-graph/PgliteDriver.js";
import { BundledEmbedder } from "../context-graph/BundledEmbedder.js";
import { TypeScriptParser } from "../context-graph/TypeScriptParser.js";
import { Indexer } from "../context-graph/Indexer.js";
import { Retriever } from "../context-graph/Retriever.js";
import { ContextGraphMcpServer } from "../mcp/ContextGraphServer.js";
import { schemaSql } from "../context-graph/schema.js";

const CODE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const SKIP = new Set(["node_modules", ".git", ".lowq", "dist", "out", "build"]);

async function collectFiles(dir: string, acc: string[] = []): Promise<string[]> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await collectFiles(full, acc);
    else if (CODE_EXT.test(entry.name)) acc.push(full);
  }
  return acc;
}

async function main(): Promise<void> {
  const root = resolve(process.argv[2] ?? ".");
  const query = process.argv.slice(3).join(" ").trim() || "user authentication and login";

  console.error(`Indexing ${root} …`);
  const driver = await PgliteDriver.create(); // in-memory for the demo
  const graph = new GraphEngine(driver);
  await graph.migrate(schemaSql);

  const embedder = new BundledEmbedder();
  const indexer = new Indexer(graph, new TypeScriptParser(), embedder);

  const files = await collectFiles(root);
  let indexed = 0;
  for (const file of files) {
    const src = await readFile(file, "utf8");
    await indexer.indexFile(relative(root, file), src);
    indexed++;
  }
  console.error(`Indexed ${indexed} file(s).\n`);

  // Query through the same MCP tool the coding agent calls.
  const retriever = new Retriever(graph, embedder);
  const mcp = new ContextGraphMcpServer(retriever, graph);
  const results = (await mcp.callTool("context_search", { query, limit: 8 })) as Array<{
    kind: string;
    name: string;
    path?: string;
    score: number;
  }>;

  console.log(`context_search("${query}"):`);
  for (const r of results) {
    console.log(`  ${r.score.toFixed(3)}  [${r.kind}] ${r.name}  — ${r.path ?? ""}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

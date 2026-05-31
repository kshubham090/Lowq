import { pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";

/**
 * BundledEmbedder — in-process embeddings for the context graph. No API key, no Ollama, no
 * subscription. Runs the all-MiniLM-L6-v2 sentence-transformer via transformers.js (ONNX),
 * producing 384-dim vectors (keep schema.sql `vector(384)` in sync).
 *
 * The model is fetched once (cached on disk by transformers.js) then runs locally. If it
 * can't be loaded (e.g. fully offline first run), we fall back to a deterministic hash
 * embedding so indexing NEVER blocks — degraded relevance, but the pipeline keeps working.
 */
export class BundledEmbedder {
  static readonly MODEL = "Xenova/all-MiniLM-L6-v2";
  static readonly DIM = 384;

  private extractor?: FeatureExtractionPipeline;
  private loadFailed = false;

  /** The function shape AgentAdapter.embed() / Indexer / Retriever expect. */
  readonly embed = async (texts: string[], _signal?: AbortSignal): Promise<number[][]> => {
    const extractor = await this.load();
    if (!extractor) return texts.map((t) => hashEmbed(t, BundledEmbedder.DIM));

    const out = await extractor(texts, { pooling: "mean", normalize: true });
    // tensor → number[][]; out.tolist() yields nested arrays of the right shape.
    return out.tolist() as number[][];
  };

  private async load(): Promise<FeatureExtractionPipeline | undefined> {
    if (this.extractor) return this.extractor;
    if (this.loadFailed) return undefined;
    try {
      this.extractor = await pipeline("feature-extraction", BundledEmbedder.MODEL);
      return this.extractor;
    } catch (err) {
      this.loadFailed = true;
      console.error(
        `[BundledEmbedder] model load failed, using deterministic fallback: ${String(err)}`,
      );
      return undefined;
    }
  }
}

/**
 * Deterministic fallback embedding: hash tokens into a fixed-dim bag-of-words vector and
 * L2-normalize. Not semantic, but stable and dependency-free so indexing never breaks.
 */
function hashEmbed(text: string, dim: number): number[] {
  const vec = new Array<number>(dim).fill(0);
  for (const token of text.toLowerCase().split(/[^a-z0-9_]+/)) {
    if (!token) continue;
    let h = 2166136261;
    for (let i = 0; i < token.length; i++) {
      h ^= token.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const slot = (h >>> 0) % dim;
    vec[slot] = (vec[slot] ?? 0) + 1;
  }
  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0)) || 1;
  return vec.map((v) => v / norm);
}

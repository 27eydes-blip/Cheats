import { createHash } from "node:crypto";
import { words } from "./text.js";

/**
 * Deterministic local embedding: feature-hashed unigrams + bigrams, signed,
 * L2-normalised, 256 dims (matches news_items.embedding vector(256)).
 * No external API: Anthropic does not offer an embeddings endpoint, and this
 * keeps matching free, offline and reproducible. Swap in a hosted embedder
 * via the Embedder interface if matching quality needs it (DECISIONS D-016).
 */
export const EMBED_DIM = 256;

export interface Embedder {
  embed(text: string): number[];
}

function h(s: string): number {
  return createHash("md5").update(s).digest().readUInt32LE(0);
}

export const hashEmbedder: Embedder = {
  embed(text: string): number[] {
    const v = new Array<number>(EMBED_DIM).fill(0);
    const ws = words(text);
    const feats = [...ws, ...ws.slice(1).map((w, i) => `${ws[i]}_${w}`)];
    for (const f of feats) {
      const x = h(f);
      v[x % EMBED_DIM]! += x & 0x80000000 ? -1 : 1;
    }
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
    return v.map((x) => Math.round((x / norm) * 1e5) / 1e5);
  },
};

export function cosine(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

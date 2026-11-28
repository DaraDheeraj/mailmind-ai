import crypto from "crypto";
import { EMBEDDING_DIMENSIONS } from "@/constants";
import { TtlCache, type CacheStats } from "@/lib/cache/ttl-cache";

const STOP_WORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "be", "been", "being",
  "have", "has", "had", "do", "does", "did", "will", "would", "could", "should",
  "can", "may", "might", "i", "me", "my", "we", "our", "you", "your", "he", "she",
  "it", "they", "them", "this", "that", "these", "those", "in", "on", "at", "to",
  "for", "of", "with", "by", "from", "about", "as", "into", "or", "and", "but",
  "if", "when", "where", "who", "what", "which", "how", "why", "find", "show",
  "get", "give", "tell", "emails", "email", "message", "messages", "subject",
]);

const embeddingCache = new TtlCache<number[]>({
  maxSize: 256,
  ttlMs: 5 * 60_000,
});

export function getEmbeddingCacheStats(): CacheStats {
  return embeddingCache.stats();
}

export function resetEmbeddingCache(): void {
  embeddingCache.clear();
}

/**
 * Computes cosine similarity between two unit vectors: dot product.
 */
export function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (vecA.length !== vecB.length) return 0;
  let dotProduct = 0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += (vecA[i] ?? 0) * (vecB[i] ?? 0);
  }
  return dotProduct;
}

/**
 * Normalizes a vector to L2 unit length.
 */
export function l2Normalize(vec: number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += (vec[i] ?? 0) * (vec[i] ?? 0);
  }
  const norm = Math.sqrt(sumSq);
  if (norm === 0) return vec;
  return vec.map((v) => v / norm);
}

/**
 * Generates a 384-dimensional dense semantic embedding vector.
 * Caches short query/snippet embeddings in an LRU TTL cache to eliminate redundant hashing.
 */
export function generateEmbedding(text: string): number[] {
  const dims = EMBEDDING_DIMENSIONS; // 384

  if (!text || text.trim().length === 0) {
    const zero = new Array<number>(dims).fill(0);
    zero[0] = 1;
    return zero;
  }

  const trimmed = text.trim();
  const canCache = trimmed.length <= 600;
  const cacheKey = canCache ? trimmed.toLowerCase() : "";
  if (canCache) {
    const cached = embeddingCache.get(cacheKey);
    if (cached) return cached;
  }

  const vector = new Array<number>(dims).fill(0);
  const cleaned = trimmed.toLowerCase().replace(/[^a-z0-9\s]/g, " ");
  const rawTokens = cleaned.split(/\s+/).filter((t) => t.length > 1);
  const contentTokens = rawTokens.filter((t) => !STOP_WORDS.has(t));
  const tokens = contentTokens.length > 0 ? contentTokens : rawTokens;

  if (tokens.length === 0) {
    vector[0] = 1;
    return vector;
  }

  const weightedFeatures: Array<{ feature: string; weight: number }> = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    weightedFeatures.push({ feature: `w:${tok}`, weight: 1.0 });

    if (i < tokens.length - 1) {
      weightedFeatures.push({ feature: `b:${tok}_${tokens[i + 1]!}`, weight: 0.75 });
    }

    if (tok.length >= 5) {
      for (let j = 0; j <= tok.length - 4 && j < 4; j++) {
        weightedFeatures.push({ feature: `sub:${tok.slice(j, j + 4)}`, weight: 0.35 });
      }
    }
  }

  for (const { feature, weight } of weightedFeatures) {
    const hash = crypto.createHash("md5").update(feature).digest();
    for (let i = 0; i < 4; i++) {
      const idx = hash.readUInt16BE(i * 2) % dims;
      const sign = (hash[8 + i] ?? 0) % 2 === 0 ? 1 : -1;
      vector[idx] = (vector[idx] ?? 0) + sign * weight;
    }
  }

  const normalized = l2Normalize(vector);
  if (canCache) {
    embeddingCache.set(cacheKey, normalized);
  }
  return normalized;
}

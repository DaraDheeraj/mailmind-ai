import { beforeEach, describe, expect, it, vi } from "vitest";
import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";
import { TtlCache } from "@/lib/cache/ttl-cache";
import { mapWithConcurrency } from "@/lib/perf/concurrency";
import { getPerfSnapshot, measureAsync, resetPerfMetrics } from "@/lib/perf/metrics";
import { apiHandler } from "@/lib/api";
import { analyzeEmailContent } from "@/lib/models/orchestrator";
import {
  cosineSimilarity,
  generateEmbedding,
  getEmbeddingCacheStats,
  resetEmbeddingCache,
} from "@/lib/rag/embeddings";

describe("Phase 10 — Performance, Caching, Concurrency & Benchmarks", () => {
  beforeEach(() => {
    resetPerfMetrics();
    resetEmbeddingCache();
  });

  it("TtlCache enforces LRU eviction, TTL expiry, prefix invalidation, and hit/miss tracking", async () => {
    const cache = new TtlCache<number>({ maxSize: 2, ttlMs: 5000 });
    cache.set("a", 1);
    cache.set("b", 2);
    expect(cache.get("a")).toBe(1); // refreshes 'a'; 'b' becomes LRU
    cache.set("c", 3); // evicts 'b'

    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")).toBe(1);
    expect(cache.get("c")).toBe(3);

    cache.set("user:1:stats", 10);
    cache.set("user:1:cats", 20);
    cache.invalidatePrefix("user:1:");
    expect(cache.get("user:1:stats")).toBeUndefined();
    expect(cache.get("user:1:cats")).toBeUndefined();

    // Short TTL expiry
    cache.set("short", 99, 100);
    expect(cache.get("short")).toBe(99);
    await new Promise((r) => setTimeout(r, 125));
    expect(cache.get("short")).toBeUndefined();

    const stats = cache.stats();
    expect(stats.hits).toBeGreaterThanOrEqual(4);
    expect(stats.misses).toBeGreaterThanOrEqual(4);
  });

  it("mapWithConcurrency caps active workers and isolates errors while speeding up batch I/O", async () => {
    let active = 0;
    let maxActive = 0;

    const items = Array.from({ length: 12 }, (_, i) => i);
    const start = performance.now();

    const settled = await mapWithConcurrency(items, 4, async (item) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 15));
      active--;
      if (item === 5) throw new Error("isolated failure");
      return item * 2;
    });

    const elapsedMs = performance.now() - start;

    expect(maxActive).toBeLessThanOrEqual(4);
    expect(maxActive).toBeGreaterThanOrEqual(2);
    expect(settled).toHaveLength(12);
    expect(settled[5]?.status).toBe("rejected");
    expect(settled[0]).toEqual({ status: "fulfilled", value: 0 });
    expect(elapsedMs).toBeLessThan(150);
  });

  it("tracks rolling latency metrics, flags slow operations, and attaches x-response-time-ms", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    await measureAsync("db.fast_query", async () => "ok", 200);
    await measureAsync(
      "db.slow_query",
      async () => {
        await new Promise((r) => setTimeout(r, 25));
        return "slow";
      },
      10
    );

    const snapshot = getPerfSnapshot();
    const slowEntry = snapshot.find((m) => m.operation === "db.slow_query");
    expect(slowEntry).toBeDefined();
    expect(slowEntry?.slowCount).toBe(1);
    expect(slowEntry?.p95Ms).toBeGreaterThanOrEqual(10);

    const handler = apiHandler(async () => NextResponse.json({ ok: true }));
    const res = await handler(new Request("http://localhost:3000/api/ping"), {});
    expect(res.status).toBe(200);
    expect(Number(res.headers.get("x-response-time-ms"))).toBeGreaterThanOrEqual(0);

    warnSpy.mockRestore();
  });

  it("benchmarks NLP analysis, embedding cache speedup, and 500-vector cosine scan", async () => {
    // 1. Benchmark 100 email NLP orchestrations
    const nlpStart = performance.now();
    for (let i = 0; i < 100; i++) {
      await analyzeEmailContent({
        subject: `Invoice #${1000 + i} Due November 30`,
        bodyText: "Please submit wire payment of $1,250.00 to Stripe before November 30, 2026.",
        sentAt: new Date("2026-11-25T10:00:00Z"),
        senderAddress: "billing@vendor.com",
      });
    }
    const nlpTotalMs = Math.round((performance.now() - nlpStart) * 100) / 100;

    // 2. Benchmark cold vs cached query embeddings (50 repeated queries)
    const queries = [
      "When is my interview?",
      "Find internship emails",
      "software subscription invoice",
      "project deadline next friday",
      "urgent security alert",
    ];
    const coldStart = performance.now();
    for (const q of queries) {
      generateEmbedding(q);
    }
    const coldMs = performance.now() - coldStart;

    const warmStart = performance.now();
    for (let r = 0; r < 50; r++) {
      for (const q of queries) {
        generateEmbedding(q);
      }
    }
    const warmMs = performance.now() - warmStart;
    const cacheStats = getEmbeddingCacheStats();

    expect(cacheStats.hits).toBe(250);
    expect(cacheStats.misses).toBe(5);
    expect(warmMs).toBeLessThan(coldMs * 10 + 10);

    // 3. Benchmark 500-chunk 384-d cosine similarity retrieval scan
    const qVec = generateEmbedding("When is my engineering interview?");
    const corpus = Array.from({ length: 500 }, (_, i) => ({
      id: new ObjectId().toString(),
      vec: generateEmbedding(`Message chunk ${i} regarding project status, invoice, or interview update`),
    }));

    const scanStart = performance.now();
    const scored = corpus.map((c) => ({ id: c.id, score: cosineSimilarity(qVec, c.vec) }));
    scored.sort((a, b) => b.score - a.score);
    const scanMs = Math.round((performance.now() - scanStart) * 100) / 100;

    expect(scored).toHaveLength(500);
    expect(scanMs).toBeLessThan(100);
    expect(nlpTotalMs).toBeLessThan(2000);

    console.info(
      `[PERF BENCHMARK] 100_nlp_emails=${nlpTotalMs}ms (${Math.round((nlpTotalMs / 100) * 100) / 100}ms/email), 5_cold_embeddings=${Math.round(coldMs * 100) / 100}ms, 250_cached_embeddings=${Math.round(warmMs * 100) / 100}ms, 500_vec_cosine_scan=${scanMs}ms`
    );
  });
});


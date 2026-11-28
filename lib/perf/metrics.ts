import { logger } from "@/lib/logger";

interface OperationBucket {
  samples: number[];
  slowCount: number;
  totalCount: number;
  maxMs: number;
}

const MAX_SAMPLES_PER_OP = 100;
const buckets = new Map<string, OperationBucket>();

export interface OperationMetrics {
  operation: string;
  count: number;
  slowCount: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
}

/**
 * Records execution timing for an operation and logs a warning if it breaches slowThresholdMs.
 */
export function recordTiming(
  operation: string,
  durationMs: number,
  slowThresholdMs: number = 500,
  meta?: Record<string, unknown>
): void {
  const rounded = Math.round(durationMs * 100) / 100;
  let bucket = buckets.get(operation);
  if (!bucket) {
    bucket = { samples: [], slowCount: 0, totalCount: 0, maxMs: 0 };
    buckets.set(operation, bucket);
  }

  bucket.totalCount++;
  bucket.maxMs = Math.max(bucket.maxMs, rounded);
  bucket.samples.push(rounded);
  if (bucket.samples.length > MAX_SAMPLES_PER_OP) {
    bucket.samples.shift();
  }

  if (rounded >= slowThresholdMs) {
    bucket.slowCount++;
    logger.warn("perf.slow_operation", {
      operation,
      durationMs: rounded,
      thresholdMs: slowThresholdMs,
      ...meta,
    });
  }
}

/**
 * Wraps an asynchronous operation with timing measurement and bottleneck detection.
 */
export async function measureAsync<T>(
  operation: string,
  fn: () => Promise<T>,
  slowThresholdMs: number = 500,
  meta?: Record<string, unknown>
): Promise<T> {
  const start = performance.now();
  try {
    return await fn();
  } finally {
    recordTiming(operation, performance.now() - start, slowThresholdMs, meta);
  }
}

/**
 * Returns aggregated rolling latency metrics (avg, p95, max, slowCount) across tracked operations.
 */
export function getPerfSnapshot(): OperationMetrics[] {
  const out: OperationMetrics[] = [];
  for (const [operation, b] of buckets.entries()) {
    if (b.samples.length === 0) continue;
    const sorted = [...b.samples].sort((a, bVal) => a - bVal);
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));

    out.push({
      operation,
      count: b.totalCount,
      slowCount: b.slowCount,
      avgMs: Math.round((sum / sorted.length) * 100) / 100,
      p95Ms: sorted[p95Idx] ?? 0,
      maxMs: b.maxMs,
    });
  }
  return out.sort((a, b) => b.p95Ms - a.p95Ms);
}

/** Clears collected metrics (test helper). */
export function resetPerfMetrics(): void {
  buckets.clear();
}


import { NextResponse } from "next/server";
import { pingDb, getDb } from "@/lib/db/mongodb";
import { apiHandler } from "@/lib/api";
import { parseEnv } from "@/lib/env";
import { VECTOR_INDEX_NAME } from "@/lib/db/indexes";
import { COLLECTION_NAMES } from "@/lib/db/collections";
import { getPerfSnapshot } from "@/lib/perf/metrics";

export const dynamic = "force-dynamic";

/**
 * Public readiness & monitoring endpoint.
 * Strictly avoids exposing secrets or database URIs.
 * Supports `?metrics=1` for rolling latency metrics and `?deep=1` for Atlas index readiness.
 */
export const GET = apiHandler(async (req) => {
  const url = new URL(req.url);
  const includeMetrics = url.searchParams.get("metrics") === "1";
  const deepCheck = url.searchParams.get("deep") === "1";

  let envConfigured = true;
  let envIssuesCount = 0;
  try {
    parseEnv(process.env);
  } catch (err: any) {
    envConfigured = false;
    envIssuesCount = Array.isArray(err?.issues) ? err.issues.length : 1;
  }

  const dbStart = performance.now();
  const dbUp = await pingDb();
  const dbLatencyMs = Math.round((performance.now() - dbStart) * 100) / 100;

  let vectorIndexReady: boolean | undefined;
  if (deepCheck && dbUp) {
    try {
      const db = await getDb();
      const indexes = await db
        .collection(COLLECTION_NAMES.chunks)
        .listSearchIndexes(VECTOR_INDEX_NAME)
        .toArray();
      vectorIndexReady = indexes.length > 0;
    } catch {
      vectorIndexReady = false;
    }
  }

  const ok = dbUp && envConfigured;

  return NextResponse.json(
    {
      status: ok ? "ok" : "degraded",
      database: dbUp ? "up" : "down",
      dbLatencyMs,
      envConfigured,
      ...(envIssuesCount > 0 ? { envIssuesCount } : {}),
      ...(deepCheck ? { vectorIndexReady } : {}),
      time: new Date().toISOString(),
      ...(includeMetrics ? { metrics: getPerfSnapshot() } : {}),
    },
    {
      status: ok ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    }
  );
});

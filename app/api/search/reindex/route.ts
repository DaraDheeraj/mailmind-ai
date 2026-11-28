import { NextResponse } from "next/server";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { getCollections, scoped } from "@/lib/db/collections";
import { backfillMissingEmbeddings } from "@/lib/rag/indexer";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { logAuditEvent } from "@/lib/security/audit";

export const dynamic = "force-dynamic";

/**
 * GET /api/search/reindex
 * Returns embedding index coverage stats for the authenticated user.
 */
export const GET = apiHandler(async () => {
  const { userId } = await requireUser();
  const { emails, chunks } = await getCollections();

  const [totalEmails, indexedChunks] = await Promise.all([
    emails.countDocuments(scoped(userId)),
    chunks.countDocuments(scoped(userId)),
  ]);

  return NextResponse.json({
    totalEmails,
    indexedChunks,
  });
});

/**
 * POST /api/search/reindex
 * Generates and stores missing 384-d semantic embeddings for the user's synced emails.
 */
export const POST = apiHandler(async (req) => {
  const { userId } = await requireUser();
  enforceRateLimit(req, "search-reindex", { userId: userId.toString(), limit: 5, windowMs: 60_000 });
  const result = await backfillMissingEmbeddings(userId, 50);
  await logAuditEvent(userId, "search.reindex_triggered", "chunks", { indexedEmails: result.indexedEmails });

  return NextResponse.json({
    success: true,
    ...result,
  });
});


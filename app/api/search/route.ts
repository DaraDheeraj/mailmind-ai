import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { badRequest } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { retrieveRelevantChunks } from "@/lib/rag/retrieval";
import { EMAIL_CATEGORIES, type EmailCategory } from "@/constants";

export const dynamic = "force-dynamic";

const searchSchema = z.object({
  query: z.string().trim().min(1, "Search query is required").max(500),
  limit: z.number().int().min(1).max(50).optional(),
  minScore: z.number().min(0).max(1).optional(),
  category: z.enum(EMAIL_CATEGORIES).optional(),
  accountId: z.string().optional(),
});

/**
 * POST /api/search
 * Executes natural language semantic vector search across email chunks.
 * Enforces strict user-level data isolation.
 */
export const POST = apiHandler(async (req) => {
  const { userId } = await requireUser();
  enforceRateLimit(req, "semantic-search", { userId: userId.toString(), limit: 30, windowMs: 60_000 });
  const body = await req.json();
  const data = searchSchema.parse(body);

  let accountId: ObjectId | undefined;
  if (data.accountId) {
    if (!ObjectId.isValid(data.accountId)) {
      throw badRequest("Invalid accountId");
    }
    accountId = new ObjectId(data.accountId);
  }

  const category = data.category as EmailCategory | undefined;

  const results = await retrieveRelevantChunks({
    userId,
    query: data.query,
    limit: data.limit ?? 10,
    minScore: data.minScore ?? 0.2,
    accountId,
    category,
    deduplicateByEmail: true,
  });

  return NextResponse.json({
    query: data.query,
    results,
    count: results.length,
  });
});

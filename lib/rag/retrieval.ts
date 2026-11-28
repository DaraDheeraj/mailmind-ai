import { ObjectId } from "mongodb";
import { getCollections, scoped } from "@/lib/db/collections";
import { VECTOR_INDEX_NAME } from "@/lib/db/indexes";
import { logger } from "@/lib/logger";
import { measureAsync } from "@/lib/perf/metrics";
import { cosineSimilarity, generateEmbedding } from "./embeddings";
import type { EmailCategory } from "@/constants";

export interface RetrievedChunk {
  chunkId: string;
  emailId: string;
  accountId: string;
  score: number;
  text: string;
  category: EmailCategory | null;
  sentAt: Date;
  subject?: string;
  from?: { name: string | null; address: string };
}

export interface RetrievalOptions {
  userId: ObjectId;
  query: string;
  limit?: number;
  minScore?: number;
  accountId?: ObjectId;
  category?: EmailCategory;
  deduplicateByEmail?: boolean;
}

/**
 * Executes semantic vector search against user-scoped email chunks.
 * Prefers MongoDB Atlas $vectorSearch with tenant pre-filter and falls back
 * transparently to exact in-memory cosine similarity when Atlas search index is unavailable.
 */
export async function retrieveRelevantChunks(options: RetrievalOptions): Promise<RetrievedChunk[]> {
  return measureAsync(
    "rag.vector_retrieval",
    () => executeRetrieval(options),
    400,
    { userId: options.userId.toString() }
  );
}

async function executeRetrieval(options: RetrievalOptions): Promise<RetrievedChunk[]> {
  const {
    userId,
    query,
    limit = 5,
    minScore = 0.2,
    accountId,
    category,
    deduplicateByEmail = true,
  } = options;

  if (!query || query.trim().length === 0) {
    return [];
  }

  const queryVector = generateEmbedding(query);
  const { chunks, emails } = await getCollections();

  // Enforce strict tenant isolation in all pre-filters
  const filter: Record<string, unknown> = { userId };
  if (accountId) filter.accountId = accountId;
  if (category) filter.category = category;

  const candidateLimit = deduplicateByEmail ? Math.min(limit * 3, 60) : limit;

  let retrievedChunks: {
    _id: ObjectId;
    emailId: ObjectId;
    accountId: ObjectId;
    text: string;
    category: EmailCategory | null;
    sentAt: Date;
    score: number;
  }[] = [];

  // Attempt 1: Native MongoDB Atlas Vector Search
  try {
    const pipeline = [
      {
        $vectorSearch: {
          index: VECTOR_INDEX_NAME,
          path: "embedding",
          queryVector,
          numCandidates: Math.max(candidateLimit * 10, 50),
          limit: candidateLimit,
          filter,
        },
      },
      {
        $project: {
          _id: 1,
          emailId: 1,
          accountId: 1,
          text: 1,
          category: 1,
          sentAt: 1,
          score: { $meta: "vectorSearchScore" },
        },
      },
    ];

    retrievedChunks = await chunks.aggregate<any>(pipeline).toArray();
  } catch (atlasErr) {
    logger.debug("vector_search.atlas_fallback_to_scan", { err: atlasErr });
  }

  // Attempt 2: Exact cosine similarity over user-scoped chunks when Atlas $vectorSearch returns empty or is unavailable
  if (retrievedChunks.length === 0) {
    const userChunks = await chunks
      .find(scoped(userId, filter as any), {
        projection: {
          _id: 1,
          emailId: 1,
          accountId: 1,
          text: 1,
          embedding: 1,
          category: 1,
          sentAt: 1,
        },
      })
      .limit(500)
      .toArray();

    const scored = userChunks.map((c) => ({
      _id: c._id,
      emailId: c.emailId,
      accountId: c.accountId,
      text: c.text,
      category: c.category,
      sentAt: c.sentAt,
      score: cosineSimilarity(queryVector, c.embedding),
    }));

    scored.sort((a, b) => b.score - a.score);
    retrievedChunks = scored.slice(0, candidateLimit);
  }

  // Filter by minimum score threshold
  const aboveThreshold = retrievedChunks.filter((c) => c.score >= minScore);
  if (aboveThreshold.length === 0) return [];

  // Deduplicate by emailId (retaining the highest-scoring chunk per parent email)
  let selectedChunks = aboveThreshold;
  if (deduplicateByEmail) {
    const seenEmailIds = new Set<string>();
    const deduped: typeof aboveThreshold = [];
    for (const c of aboveThreshold) {
      const eKey = c.emailId.toString();
      if (!seenEmailIds.has(eKey)) {
        seenEmailIds.add(eKey);
        deduped.push(c);
        if (deduped.length >= limit) break;
      }
    }
    selectedChunks = deduped;
  } else {
    selectedChunks = aboveThreshold.slice(0, limit);
  }

  // Enrich with parent email metadata (subject, sender) strictly scoped to userId
  const emailIds = Array.from(new Set(selectedChunks.map((c) => c.emailId)));
  const emailDocs = await emails
    .find(scoped(userId, { _id: { $in: emailIds } }), {
      projection: { _id: 1, subject: 1, from: 1 },
    })
    .toArray();

  const emailMap = new Map(emailDocs.map((e) => [e._id.toString(), e]));

  return selectedChunks.map((c) => {
    const parent = emailMap.get(c.emailId.toString());
    return {
      chunkId: c._id.toString(),
      emailId: c.emailId.toString(),
      accountId: c.accountId.toString(),
      score: Math.round(c.score * 100) / 100,
      text: c.text,
      category: c.category,
      sentAt: c.sentAt instanceof Date ? c.sentAt : new Date(c.sentAt),
      subject: parent?.subject,
      from: parent?.from,
    };
  });
}

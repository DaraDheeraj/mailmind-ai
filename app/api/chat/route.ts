import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { badRequest, notFound } from "@/lib/errors";
import { getCollections, scoped } from "@/lib/db/collections";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { retrieveRelevantChunks } from "@/lib/rag/retrieval";
import { generateRAGAnswer } from "@/lib/rag/generator";

export const dynamic = "force-dynamic";

const chatSchema = z.object({
  message: z.string().trim().min(1, "Message cannot be empty").max(2000),
  conversationId: z.string().optional(),
});

/**
 * POST /api/chat
 * Answers natural language questions grounded in the authenticated user's synchronized emails.
 * Enforces strict tenant isolation and returns clickable source citations.
 */
export const POST = apiHandler(async (req) => {
  const { userId } = await requireUser();
  enforceRateLimit(req, "rag-chat", { userId: userId.toString(), limit: 20, windowMs: 60_000 });
  const body = await req.json();
  const { message, conversationId } = chatSchema.parse(body);

  if (conversationId && !ObjectId.isValid(conversationId)) {
    throw badRequest("Invalid conversation ID");
  }

  // 1. Retrieve authorized semantic context chunks (deduplicated per email)
  const relevantChunks = await retrieveRelevantChunks({
    userId,
    query: message,
    limit: 5,
    minScore: 0.2,
    deduplicateByEmail: true,
  });

  // 2. Synthesize grounded answer with clickable source citations
  const ragResult = generateRAGAnswer(message, relevantChunks);

  const { conversations } = await getCollections();
  const now = new Date();

  const sourceEmailIds = Array.from(new Set(relevantChunks.map((c) => new ObjectId(c.emailId))));

  let convId: ObjectId;
  if (conversationId) {
    convId = new ObjectId(conversationId);
    const updateRes = await conversations.updateOne(
      scoped(userId, { _id: convId }),
      {
        $push: {
          messages: {
            $each: [
              { role: "user", content: message, sourceEmailIds: [], at: now },
              { role: "assistant", content: ragResult.answer, sourceEmailIds, at: now },
            ],
          },
        },
        $set: { updatedAt: now },
      }
    );
    if (updateRes.matchedCount === 0) {
      throw notFound("Conversation not found");
    }
  } else {
    const insertRes = await conversations.insertOne({
      _id: new ObjectId(),
      userId,
      title: message.slice(0, 50),
      messages: [
        { role: "user", content: message, sourceEmailIds: [], at: now },
        { role: "assistant", content: ragResult.answer, sourceEmailIds, at: now },
      ],
      createdAt: now,
      updatedAt: now,
    });
    convId = insertRes.insertedId;
  }

  return NextResponse.json({
    conversationId: convId.toString(),
    answer: ragResult.answer,
    citations: ragResult.citations,
    hasEvidence: ragResult.hasEvidence,
  });
});

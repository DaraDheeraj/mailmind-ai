import { ObjectId } from "mongodb";
import { getCollections, scoped } from "@/lib/db/collections";
import { logger } from "@/lib/logger";
import { mapWithConcurrency } from "@/lib/perf/concurrency";
import { measureAsync } from "@/lib/perf/metrics";
import { chunkEmailText } from "./chunker";
import { generateEmbedding } from "./embeddings";
import type { EmailChunkDoc } from "@/types/models";

export interface IndexBatchResult {
  indexedEmails: number;
  totalChunks: number;
  failedEmails: number;
}

/**
 * Generates and persists 384-d semantic vector chunks in MongoDB with bounded concurrency.
 * Ensures idempotency on (emailId, chunkIndex) and prunes stale higher-index chunks.
 */
export async function indexEmailsForUser(
  userId: ObjectId,
  emailIds: ObjectId[]
): Promise<IndexBatchResult> {
  if (emailIds.length === 0) {
    return { indexedEmails: 0, totalChunks: 0, failedEmails: 0 };
  }

  return measureAsync(
    "rag.index_batch",
    async () => {
      const { emails, analysis, chunks } = await getCollections();
      let indexedEmails = 0;
      let totalChunks = 0;
      let failedEmails = 0;

      const settled = await mapWithConcurrency(emailIds, 4, async (emailId) => {
        const [email, ai] = await Promise.all([
          emails.findOne(scoped(userId, { _id: emailId })),
          analysis.findOne(scoped(userId, { emailId }), { projection: { category: 1 } }),
        ]);

        if (!email) return 0;

        const textChunks = chunkEmailText(email.subject, email.bodyText);

        await Promise.all(
          textChunks.map((tc) => {
            const vector = generateEmbedding(tc.text);
            const chunkDoc: Omit<EmailChunkDoc, "_id"> = {
              userId,
              accountId: email.accountId,
              emailId: email._id,
              threadId: email.threadId,
              chunkIndex: tc.chunkIndex,
              text: tc.text,
              embedding: vector,
              embeddingModel: "all-MiniLM-L6-v2",
              category: ai?.category || null,
              sentAt: email.sentAt,
            };

            return chunks.updateOne(
              scoped(userId, { emailId: email._id, chunkIndex: tc.chunkIndex }),
              { $set: chunkDoc },
              { upsert: true }
            );
          })
        );

        await chunks.deleteMany(
          scoped(userId, {
            emailId: email._id,
            chunkIndex: { $gte: textChunks.length },
          })
        );

        return textChunks.length;
      });

      for (let i = 0; i < settled.length; i++) {
        const r = settled[i]!;
        if (r.status === "fulfilled") {
          if (r.value > 0) {
            indexedEmails++;
            totalChunks += r.value;
          }
        } else {
          failedEmails++;
          logger.error("rag.indexer.email_failed", {
            userId: userId.toString(),
            emailId: emailIds[i]?.toString(),
            err: r.reason,
          });
        }
      }

      return { indexedEmails, totalChunks, failedEmails };
    },
    1000,
    { batchSize: emailIds.length }
  );
}

/**
 * Finds recent emails for a user that lack vector chunks and indexes them.
 */
export async function backfillMissingEmbeddings(
  userId: ObjectId,
  limit: number = 50
): Promise<IndexBatchResult> {
  const { emails, chunks } = await getCollections();

  const recentEmails = await emails
    .find(scoped(userId), { projection: { _id: 1 } })
    .sort({ sentAt: -1 })
    .limit(Math.min(Math.max(limit, 1), 100))
    .toArray();

  if (recentEmails.length === 0) {
    return { indexedEmails: 0, totalChunks: 0, failedEmails: 0 };
  }

  const recentIds = recentEmails.map((e) => e._id);
  const existingChunks = await chunks
    .find(scoped(userId, { emailId: { $in: recentIds }, chunkIndex: 0 }), {
      projection: { emailId: 1 },
    })
    .toArray();

  const indexedSet = new Set(existingChunks.map((c) => c.emailId.toString()));
  const missingIds = recentIds.filter((id) => !indexedSet.has(id.toString()));

  if (missingIds.length === 0) {
    return { indexedEmails: 0, totalChunks: 0, failedEmails: 0 };
  }

  return indexEmailsForUser(userId, missingIds);
}

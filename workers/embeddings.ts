import { ObjectId } from "mongodb";
import { inngest } from "@/workers/client";
import { logger } from "@/lib/logger";
import { indexEmailsForUser } from "@/lib/rag/indexer";

export const emailEmbedBatch = inngest.createFunction(
  {
    id: "email-embed-batch",
    triggers: [{ event: "email/embed.batch" }],
    concurrency: { limit: 2, key: "event.data.userId" },
    retries: 2,
  },
  async ({ event, step }) => {
    const { userId, emailIds } = event.data as { userId: string; emailIds: string[] };
    const userObjectId = new ObjectId(userId);
    const objectIds = emailIds.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));

    const result = await step.run("generate-and-index-embeddings", async () => {
      return indexEmailsForUser(userObjectId, objectIds);
    });

    logger.info("email_embed.batch_completed", {
      userId,
      indexedEmails: result.indexedEmails,
      totalChunks: result.totalChunks,
      failedEmails: result.failedEmails,
    });

    return { success: true, ...result };
  }
);

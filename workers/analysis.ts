import { ObjectId } from "mongodb";
import { inngest } from "@/workers/client";
import { getCollections, scoped } from "@/lib/db/collections";
import { logger } from "@/lib/logger";
import { mapWithConcurrency } from "@/lib/perf/concurrency";
import { runEmailAnalysis } from "@/lib/analysis/service";

/**
 * Inngest function for batch email AI/ML analysis.
 * Skips emails already analyzed with the current model version (unless forced)
 * and processes remaining items with bounded concurrency.
 */
export const emailAnalyzeBatch = inngest.createFunction(
  {
    id: "email-analyze-batch",
    triggers: [{ event: "email/analyze.batch" }],
    concurrency: { limit: 3, key: "event.data.userId" },
    retries: 2,
  },
  async ({ event, step }) => {
    const { userId, emailIds, force = false } = event.data as {
      userId: string;
      emailIds: string[];
      force?: boolean;
    };
    const userObjectId = new ObjectId(userId);
    const validIds = emailIds.filter((id) => ObjectId.isValid(id));

    const analyzedIds = await step.run("run-nlp-batch", async () => {
      let targetIds = validIds;

      // Avoid redundant AI analysis for emails already completed on current model version
      if (!force && validIds.length > 0) {
        const { analysis } = await getCollections();
        const alreadyDone = await analysis
          .find(
            scoped(userObjectId, {
              emailId: { $in: validIds.map((id) => new ObjectId(id)) },
              status: "complete",
              "model.version": "1.0.0",
            }),
            { projection: { emailId: 1 } }
          )
          .toArray();
        const doneSet = new Set(alreadyDone.map((a) => a.emailId.toString()));
        targetIds = validIds.filter((id) => !doneSet.has(id));
      }

      if (targetIds.length === 0) return [];

      const settled = await mapWithConcurrency(targetIds, 4, async (idStr) => {
        await runEmailAnalysis(userObjectId, new ObjectId(idStr));
        return idStr;
      });

      const processed: string[] = [];
      for (let i = 0; i < settled.length; i++) {
        const r = settled[i]!;
        if (r.status === "fulfilled") {
          processed.push(r.value);
        } else {
          logger.error("email_analysis.single_failed_in_batch", {
            emailId: targetIds[i],
            err: r.reason,
          });
        }
      }

      return processed;
    });

    if (analyzedIds.length > 0) {
      await step.run("trigger-embeddings", async () => {
        await inngest.send({
          name: "email/embed.batch",
          data: { userId, emailIds: analyzedIds },
        });
      });
    }

    logger.info("email_analysis.batch_completed", {
      userId,
      count: analyzedIds.length,
      total: validIds.length,
    });
    return { success: true, analyzedCount: analyzedIds.length, totalRequested: validIds.length };
  }
);

/**
 * Inngest function for on-demand single email AI/ML analysis.
 */
export const emailAnalyzeSingle = inngest.createFunction(
  {
    id: "email-analyze-single",
    triggers: [{ event: "email/analyze.single" }],
    concurrency: { limit: 5, key: "event.data.userId" },
    retries: 2,
  },
  async ({ event, step }) => {
    const { userId, emailId } = event.data as { userId: string; emailId: string };
    const userObjectId = new ObjectId(userId);
    const emailObjectId = new ObjectId(emailId);

    const result = await step.run("run-nlp-single", async () => {
      return runEmailAnalysis(userObjectId, emailObjectId);
    });

    await step.run("trigger-embedding-single", async () => {
      await inngest.send({
        name: "email/embed.batch",
        data: { userId, emailIds: [emailId] },
      });
    });

    logger.info("email_analysis.single_completed", {
      userId,
      emailId,
      category: result.analysis.category,
    });
    return {
      success: true,
      emailId,
      category: result.analysis.category,
      priority: result.analysis.priority,
    };
  }
);

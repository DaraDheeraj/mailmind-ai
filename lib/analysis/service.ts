import { ObjectId } from "mongodb";
import crypto from "crypto";
import { getCollections, scoped } from "@/lib/db/collections";
import { logger } from "@/lib/logger";
import { notFound } from "@/lib/errors";
import { TtlCache } from "@/lib/cache/ttl-cache";
import { measureAsync } from "@/lib/perf/metrics";
import { analyzeEmailContent } from "@/lib/models/orchestrator";
import type { DeadlineDoc, EmailAnalysisDoc, EmailDoc, TaskDoc } from "@/types/models";
import type { EmailCategory, PriorityLevel } from "@/constants";

const statusStatsCache = new TtlCache<AnalysisStatusStats>({
  maxSize: 200,
  ttlMs: 15_000,
});

export function resetAnalysisStatsCache(): void {
  statusStatsCache.clear();
}

export function makeDedupeKey(prefix: string, seed: string): string {
  const hash = crypto.createHash("sha256").update(seed).digest("hex").slice(0, 16);
  return `${prefix}_${hash}`;
}

export interface EmailAnalysisResult {
  analysis: EmailAnalysisDoc;
  tasksCount: number;
  deadlinesCount: number;
}

export interface EmailAnalysisDetail {
  email: EmailDoc;
  analysis: EmailAnalysisDoc | null;
  tasks: TaskDoc[];
  deadlines: DeadlineDoc[];
}

export interface AnalysisStatusStats {
  totalEmails: number;
  analyzedEmails: number;
  pendingEmails: number;
  failedEmails: number;
  categoryDistribution: Record<EmailCategory, number>;
  priorityDistribution: Record<PriorityLevel, number>;
  unreadHighPriority: number;
}

/**
 * Executes full AI/ML analysis for a specific email, updating MongoDB collections
 * for analysis, extracted tasks, and deadlines with parallelized idempotent upserts.
 */
export async function runEmailAnalysis(
  userId: ObjectId,
  emailId: ObjectId
): Promise<EmailAnalysisResult> {
  return measureAsync(
    "analysis.run_email",
    async () => {
      const { emails, analysis, tasks, deadlines } = await getCollections();

      const email = await emails.findOne(scoped(userId, { _id: emailId }));
      if (!email) {
        throw notFound("Email not found");
      }

      const now = new Date();

      try {
        const result = await analyzeEmailContent({
          subject: email.subject,
          bodyText: email.bodyText,
          sentAt: email.sentAt,
          senderAddress: email.from.address,
        });

        const analysisDoc: Omit<EmailAnalysisDoc, "_id"> = {
          userId,
          emailId,
          status: "complete",
          category: result.category,
          categoryConfidence: result.categoryConfidence,
          importanceScore: result.importanceScore,
          priority: result.priority,
          summary: result.summary,
          sentiment: result.sentiment,
          replyRequired: result.replyRequired,
          spamProbability: result.spamProbability,
          entities: result.entities,
          model: {
            name: result.modelMetadata.name,
            version: result.modelMetadata.version,
            promptVersion: result.modelMetadata.rulesVersion,
          },
          analyzedAt: now,
          error: null,
        };

        await analysis.updateOne(
          { emailId },
          { $set: analysisDoc },
          { upsert: true }
        );

        const emailIdStr = emailId.toString();

        // Parallelize idempotent upserts for extracted tasks and deadlines
        const taskOps =
          tasks && typeof tasks.updateOne === "function"
            ? result.tasks.map((t) => {
                const dedupeKey = makeDedupeKey("task", `${emailIdStr}_${t.title}`);
                const taskDoc: Omit<TaskDoc, "_id"> = {
                  userId,
                  emailId,
                  title: t.title,
                  description: t.description,
                  dueAt: t.dueAt,
                  timezone: "UTC",
                  status: "suggested",
                  confidence: t.confidence,
                  evidence: t.evidence,
                  dedupeKey,
                  createdAt: now,
                  updatedAt: now,
                };
                return tasks.updateOne(
                  scoped(userId, { dedupeKey }),
                  { $setOnInsert: taskDoc },
                  { upsert: true }
                );
              })
            : [];

        const deadlineOps =
          deadlines && typeof deadlines.updateOne === "function"
            ? result.deadlines.map((d) => {
                const dedupeKey = makeDedupeKey(
                  "deadline",
                  `${emailIdStr}_${d.dueAt.getTime()}_${d.originalPhrase}`
                );
                const deadlineDoc: Omit<DeadlineDoc, "_id"> = {
                  userId,
                  emailId,
                  title: d.title,
                  dueAt: d.dueAt,
                  timezone: d.timezone,
                  originalPhrase: d.originalPhrase,
                  confidence: d.confidence,
                  status: "candidate",
                  reminderEnabled: false,
                  dedupeKey,
                  createdAt: now,
                };
                return deadlines.updateOne(
                  scoped(userId, { dedupeKey }),
                  { $setOnInsert: deadlineDoc },
                  { upsert: true }
                );
              })
            : [];

        const [taskResults, deadlineResults] = await Promise.all([
          Promise.all(taskOps),
          Promise.all(deadlineOps),
        ]);

        const tasksInserted = taskResults.filter((r) => r?.upsertedCount && r.upsertedCount > 0).length;
        const deadlinesInserted = deadlineResults.filter(
          (r) => r?.upsertedCount && r.upsertedCount > 0
        ).length;

        statusStatsCache.invalidate(userId.toString());

        logger.info("analysis.service.complete", {
          userId: userId.toString(),
          emailId: emailIdStr,
          category: result.category,
          priority: result.priority,
          tasks: tasksInserted,
          deadlines: deadlinesInserted,
        });

        const finalDoc: EmailAnalysisDoc = {
          _id: new ObjectId(),
          ...analysisDoc,
        };

        return {
          analysis: finalDoc,
          tasksCount: tasksInserted,
          deadlinesCount: deadlinesInserted,
        };
      } catch (err: any) {
        logger.error("analysis.service.failed", {
          userId: userId.toString(),
          emailId: emailId.toString(),
          err,
        });

        const failedDoc: Partial<EmailAnalysisDoc> = {
          userId,
          emailId,
          status: "failed",
          error: err?.message || "Unknown analysis error",
          analyzedAt: now,
        };

        await analysis.updateOne(
          { emailId },
          { $set: failedDoc },
          { upsert: true }
        );

        statusStatsCache.invalidate(userId.toString());
        throw err;
      }
    },
    300,
    { emailId: emailId.toString() }
  );
}

/**
 * Retrieves the full email, analysis document, tasks, and deadlines for a given email.
 */
export async function getAnalysisDetail(
  userId: ObjectId,
  emailId: ObjectId
): Promise<EmailAnalysisDetail> {
  const { emails, analysis, tasks, deadlines } = await getCollections();

  const email = await emails.findOne(scoped(userId, { _id: emailId }));
  if (!email) {
    throw notFound("Email not found");
  }

  const [aiAnalysis, emailTasks, emailDeadlines] = await Promise.all([
    analysis.findOne(scoped(userId, { emailId })),
    tasks.find(scoped(userId, { emailId })).toArray(),
    deadlines.find(scoped(userId, { emailId })).toArray(),
  ]);

  return {
    email,
    analysis: aiAnalysis,
    tasks: emailTasks,
    deadlines: emailDeadlines,
  };
}

/**
 * Computes aggregate analysis status statistics for the authenticated user.
 * Uses projection + 15s per-user TTL cache to avoid repeated heavy scans.
 */
export async function getAnalysisStatusStats(userId: ObjectId): Promise<AnalysisStatusStats> {
  const cacheKey = userId.toString();
  const cached = statusStatsCache.get(cacheKey);
  if (cached) return cached;

  const { emails, analysis } = await getCollections();

  const [totalEmails, allAnalysis, unreadHighPriority] = await Promise.all([
    emails.countDocuments(scoped(userId, {})),
    analysis
      .find(scoped(userId, {}), { projection: { status: 1, category: 1, priority: 1 } })
      .toArray(),
    emails.countDocuments(scoped(userId, { isRead: false, "analysis.priority": "High" })),
  ]);

  let analyzedCount = 0;
  let pendingCount = 0;
  let failedCount = 0;

  const categoryDistribution: Record<EmailCategory, number> = {
    Important: 0,
    Deadlines: 0,
    "Jobs & Career": 0,
    Education: 0,
    Meetings: 0,
    Promotions: 0,
    Personal: 0,
    Finance: 0,
    Spam: 0,
    General: 0,
  };

  const priorityDistribution: Record<PriorityLevel, number> = {
    High: 0,
    Medium: 0,
    Low: 0,
  };

  for (const doc of allAnalysis) {
    if (doc.status === "complete") {
      analyzedCount++;
      if (doc.category && doc.category in categoryDistribution) {
        categoryDistribution[doc.category]++;
      }
      if (doc.priority && doc.priority in priorityDistribution) {
        priorityDistribution[doc.priority]++;
      }
    } else if (doc.status === "pending") {
      pendingCount++;
    } else if (doc.status === "failed") {
      failedCount++;
    }
  }

  const result: AnalysisStatusStats = {
    totalEmails,
    analyzedEmails: analyzedCount,
    pendingEmails: pendingCount,
    failedEmails: failedCount,
    categoryDistribution,
    priorityDistribution,
    unreadHighPriority,
  };

  statusStatsCache.set(cacheKey, result);
  return result;
}

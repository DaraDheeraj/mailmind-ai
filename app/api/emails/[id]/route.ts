import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { getCollections, scoped } from "@/lib/db/collections";
import { badRequest, notFound } from "@/lib/errors";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

const PatchEmailSchema = z.object({
  isRead: z.boolean(),
});

/**
 * GET /api/emails/[id]
 * Retrieves complete email details including body text, AI analysis,
 * associated extracted tasks, and candidate deadlines.
 */
export const GET = apiHandler(async (_req, context) => {
  const { userId } = await requireUser();
  const { id } = await (context as RouteParams).params;
  if (!ObjectId.isValid(id)) throw badRequest("Invalid email ID");

  const emailId = new ObjectId(id);
  const { emails, analysis, tasks, deadlines } = await getCollections();

  const email = await emails.findOne(scoped(userId, { _id: emailId }));
  if (!email) throw notFound("Email not found");

  const [aiAnalysis, emailTasks, emailDeadlines] = await Promise.all([
    analysis.findOne(scoped(userId, { emailId })),
    tasks.find(scoped(userId, { emailId })).toArray(),
    deadlines.find(scoped(userId, { emailId })).toArray(),
  ]);

  return NextResponse.json({
    email: {
      id: email._id.toString(),
      accountId: email.accountId.toString(),
      providerMessageId: email.providerMessageId,
      threadId: email.threadId,
      from: email.from,
      to: email.to,
      cc: email.cc,
      subject: email.subject,
      bodyText: email.bodyText,
      hasHtml: email.hasHtml,
      hasAttachments: email.hasAttachments,
      isRead: email.isRead,
      labels: email.labels,
      sentAt: email.sentAt.toISOString(),
      importedAt: email.importedAt.toISOString(),
    },
    analysis: aiAnalysis
      ? {
          status: aiAnalysis.status,
          category: aiAnalysis.category,
          categoryConfidence: aiAnalysis.categoryConfidence,
          priority: aiAnalysis.priority,
          importanceScore: aiAnalysis.importanceScore,
          summary: aiAnalysis.summary,
          sentiment: aiAnalysis.sentiment,
          replyRequired: aiAnalysis.replyRequired,
          spamProbability: aiAnalysis.spamProbability,
          entities: aiAnalysis.entities,
          model: aiAnalysis.model,
          analyzedAt: aiAnalysis.analyzedAt ? aiAnalysis.analyzedAt.toISOString() : null,
          error: aiAnalysis.error ?? null,
        }
      : null,
    tasks: emailTasks.map((t) => ({
      id: t._id.toString(),
      title: t.title,
      description: t.description,
      dueAt: t.dueAt ? t.dueAt.toISOString() : null,
      status: t.status,
      confidence: t.confidence,
    })),
    deadlines: emailDeadlines.map((d) => ({
      id: d._id.toString(),
      title: d.title,
      dueAt: d.dueAt.toISOString(),
      originalPhrase: d.originalPhrase,
      confidence: d.confidence,
      status: d.status,
      reminderEnabled: d.reminderEnabled,
    })),
  });
});

/**
 * PATCH /api/emails/[id]
 * Updates email read status in MongoDB scoped to the authenticated user.
 */
export const PATCH = apiHandler(async (req, context) => {
  const { userId } = await requireUser();
  const { id } = await (context as RouteParams).params;
  if (!ObjectId.isValid(id)) throw badRequest("Invalid email ID");

  const body = await req.json();
  const { isRead } = PatchEmailSchema.parse(body);

  const emailId = new ObjectId(id);
  const { emails } = await getCollections();

  const updateRes = await emails.updateOne(
    scoped(userId, { _id: emailId }),
    { $set: { isRead, updatedAt: new Date() } }
  );

  if (updateRes.matchedCount === 0) {
    throw notFound("Email not found");
  }

  return NextResponse.json({
    success: true,
    email: { id, isRead },
  });
});

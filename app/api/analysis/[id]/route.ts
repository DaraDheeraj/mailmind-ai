import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { badRequest } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { getAnalysisDetail, runEmailAnalysis } from "@/lib/analysis/service";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * GET /api/analysis/[id]
 * Retrieves the persistent AI/ML analysis, extracted tasks, and deadlines for a given email.
 */
export const GET = apiHandler(async (_req, context) => {
  const { userId } = await requireUser();
  const { id } = await (context as RouteParams).params;
  if (!ObjectId.isValid(id)) throw badRequest("Invalid email ID");

  const emailId = new ObjectId(id);
  const detail = await getAnalysisDetail(userId, emailId);

  return NextResponse.json({
    success: true,
    emailId: id,
    analysis: detail.analysis,
    tasks: detail.tasks.map((t) => ({
      id: t._id.toString(),
      title: t.title,
      description: t.description,
      dueAt: t.dueAt ? t.dueAt.toISOString() : null,
      status: t.status,
      confidence: t.confidence,
    })),
    deadlines: detail.deadlines.map((d) => ({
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
 * POST /api/analysis/[id]
 * Reruns AI/ML analysis for an email message, updating analysis, tasks, and deadlines.
 */
export const POST = apiHandler(async (req, context) => {
  const { userId } = await requireUser();
  enforceRateLimit(req, "analysis-single", { userId: userId.toString(), limit: 20, windowMs: 60_000 });
  const { id } = await (context as RouteParams).params;
  if (!ObjectId.isValid(id)) throw badRequest("Invalid email ID");

  const emailId = new ObjectId(id);
  const result = await runEmailAnalysis(userId, emailId);

  return NextResponse.json({
    success: true,
    analysis: result.analysis,
    tasksCount: result.tasksCount,
    deadlinesCount: result.deadlinesCount,
  });
});

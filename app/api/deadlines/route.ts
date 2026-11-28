import { NextResponse } from "next/server";
import type { ObjectId } from "mongodb";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { getCollections, scoped } from "@/lib/db/collections";
import { formatDateInTimezone, isItemOverdue, normalizeTimezone } from "@/lib/utils/timezone";

export const dynamic = "force-dynamic";

/**
 * GET /api/deadlines
 * Lists extracted deadlines for the user sorted chronologically with timezone formatting and overdue status.
 */
export const GET = apiHandler(async (req) => {
  const { userId } = await requireUser();
  const url = new URL(req.url);
  const statusParam = url.searchParams.get("status");
  const overdueParam = url.searchParams.get("overdue") === "true";

  const filter: Record<string, unknown> = {};
  if (statusParam && ["candidate", "confirmed", "dismissed"].includes(statusParam)) {
    filter.status = statusParam;
  }

  const now = new Date();
  if (overdueParam) {
    filter.dueAt = { $lt: now };
    filter.status = { $ne: "dismissed" };
  }

  const { deadlines, emails } = await getCollections();

  const userDeadlines = await deadlines
    .find(scoped(userId, filter as any))
    .sort({ dueAt: 1 })
    .toArray();

  const emailIds: ObjectId[] = Array.from(new Set(userDeadlines.map((d) => d.emailId)));
  const emailDocs =
    emailIds.length > 0 && emails
      ? await emails
          .find(scoped(userId, { _id: { $in: emailIds } }), { projection: { subject: 1, from: 1 } })
          .toArray()
      : [];

  const emailMap = new Map(emailDocs.map((e) => [e._id.toString(), e]));

  const formatted = userDeadlines.map((d) => {
    const parentEmail = emailMap.get(d.emailId.toString());
    const tz = normalizeTimezone(d.timezone);
    const isOverdue = isItemOverdue(d.dueAt, d.status, now);
    return {
      id: d._id.toString(),
      emailId: d.emailId.toString(),
      title: d.title,
      dueAt: d.dueAt.toISOString(),
      formattedDueAt: formatDateInTimezone(d.dueAt, tz),
      timezone: tz,
      originalPhrase: d.originalPhrase,
      confidence: d.confidence,
      status: d.status,
      reminderEnabled: d.reminderEnabled,
      isOverdue,
      sourceEmail: parentEmail
        ? {
            id: d.emailId.toString(),
            subject: parentEmail.subject,
            from: parentEmail.from.name || parentEmail.from.address,
          }
        : null,
    };
  });

  return NextResponse.json({ deadlines: formatted });
});

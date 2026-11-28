import { NextResponse } from "next/server";
import { ObjectId, type Filter } from "mongodb";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { getCollections, scoped } from "@/lib/db/collections";
import { EMAIL_CATEGORIES, PRIORITY_LEVELS, type EmailCategory, type PriorityLevel } from "@/constants";
import { escapeRegex, type InboxSortOption } from "@/lib/inbox/types";
import type { EmailAnalysisDoc, EmailDoc } from "@/types/models";

export const dynamic = "force-dynamic";

const VALID_SORTS: InboxSortOption[] = ["date_desc", "date_asc", "importance_desc", "importance_asc"];

function serializeEmailItem(e: EmailDoc, ai: EmailAnalysisDoc | undefined) {
  return {
    id: e._id.toString(),
    accountId: e.accountId.toString(),
    providerMessageId: e.providerMessageId,
    threadId: e.threadId,
    from: e.from,
    to: e.to,
    subject: e.subject,
    snippet: e.bodyText ? e.bodyText.slice(0, 180).trim() : "",
    hasHtml: e.hasHtml,
    hasAttachments: e.hasAttachments,
    isRead: e.isRead,
    labels: e.labels,
    sentAt: e.sentAt.toISOString(),
    analysis: ai
      ? {
          status: ai.status,
          category: ai.category,
          categoryConfidence: ai.categoryConfidence,
          priority: ai.priority,
          importanceScore: ai.importanceScore,
          summary: ai.summary,
          sentiment: ai.sentiment,
          replyRequired: ai.replyRequired,
          spamProbability: ai.spamProbability,
        }
      : null,
  };
}

/**
 * GET /api/emails
 * Retrieves paginated email messages for the authenticated user.
 * Supports filtering by accountId, category, priority, unread state, text search (q),
 * sorting (date_desc, date_asc, importance_desc, importance_asc), and cursor pagination.
 */
export const GET = apiHandler(async (req: Request) => {
  const { userId } = await requireUser();
  const url = new URL(req.url);
  const searchParams = url.searchParams;

  const accountIdParam = searchParams.get("accountId");
  const cursorParam = searchParams.get("cursor");
  const rawLimit = parseInt(searchParams.get("limit") || "25", 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 50) : 25;
  const unreadOnly = searchParams.get("unreadOnly") === "true";

  const rawCategory = searchParams.get("category");
  const categoryParam =
    rawCategory && (EMAIL_CATEGORIES as readonly string[]).includes(rawCategory)
      ? (rawCategory as EmailCategory)
      : null;

  const rawPriority = searchParams.get("priority");
  const priorityParam =
    rawPriority && (PRIORITY_LEVELS as readonly string[]).includes(rawPriority)
      ? (rawPriority as PriorityLevel)
      : null;

  const queryParam = searchParams.get("q")?.trim() || "";
  const rawSort = searchParams.get("sort") as InboxSortOption | null;
  const sort: InboxSortOption = rawSort && VALID_SORTS.includes(rawSort) ? rawSort : "date_desc";

  const emailFilter: Filter<EmailDoc> = {};

  if (accountIdParam && ObjectId.isValid(accountIdParam)) {
    emailFilter.accountId = new ObjectId(accountIdParam);
  }

  if (unreadOnly) {
    emailFilter.isRead = false;
  }

  if (queryParam.length > 0) {
    const safeRegex = new RegExp(escapeRegex(queryParam), "i");
    emailFilter.$or = [
      { subject: safeRegex },
      { bodyText: safeRegex },
      { "from.name": safeRegex },
      { "from.address": safeRegex },
    ];
  }

  const { emails, analysis } = await getCollections();

  // If filtering by AI category or priority, retrieve matching email IDs first
  if (categoryParam || priorityParam) {
    const analysisFilter: Filter<EmailAnalysisDoc> = {};
    if (categoryParam) analysisFilter.category = categoryParam;
    if (priorityParam) analysisFilter.priority = priorityParam;

    const matchedAnalysis = await analysis
      .find(scoped(userId, analysisFilter), { projection: { emailId: 1 } })
      .limit(500)
      .toArray();

    const matchedIds = matchedAnalysis.map((a) => a.emailId);
    if (matchedIds.length === 0) {
      return NextResponse.json({
        emails: [],
        pagination: { hasMore: false, nextCursor: null, count: 0 },
      });
    }
    emailFilter._id = { $in: matchedIds };
  }

  // Importance-based sorting joins emails + analysis before slicing by offset cursor
  if (sort === "importance_desc" || sort === "importance_asc") {
    const offset = cursorParam ? Math.max(0, parseInt(cursorParam, 10) || 0) : 0;
    const candidateEmails = await emails
      .find(scoped(userId, emailFilter), { projection: { cc: 0, importedAt: 0, updatedAt: 0 } })
      .sort({ sentAt: -1 })
      .limit(500)
      .toArray();

    const candidateIds = candidateEmails.map((e) => e._id);
    const analysisDocs =
      candidateIds.length > 0
        ? await analysis
            .find(scoped(userId, { emailId: { $in: candidateIds } }), {
              projection: { entities: 0, model: 0, error: 0 },
            })
            .toArray()
        : [];
    const analysisByEmailId = new Map(analysisDocs.map((a) => [a.emailId.toString(), a]));

    const sorted = [...candidateEmails].sort((a, b) => {
      const scoreA = analysisByEmailId.get(a._id.toString())?.importanceScore ?? -1;
      const scoreB = analysisByEmailId.get(b._id.toString())?.importanceScore ?? -1;
      if (scoreA !== scoreB) {
        return sort === "importance_desc" ? scoreB - scoreA : scoreA - scoreB;
      }
      return b.sentAt.getTime() - a.sentAt.getTime();
    });

    const pageSlice = sorted.slice(offset, offset + limit);
    const hasMore = offset + limit < sorted.length;
    const items = pageSlice.map((e) => serializeEmailItem(e, analysisByEmailId.get(e._id.toString())));

    return NextResponse.json({
      emails: items,
      pagination: {
        hasMore,
        nextCursor: hasMore ? String(offset + limit) : null,
        count: items.length,
      },
    });
  }

  // Keyset cursor pagination on sentAt (date_desc default, or date_asc)
  const isAsc = sort === "date_asc";
  if (cursorParam) {
    const cursorDate = new Date(cursorParam);
    if (!isNaN(cursorDate.getTime())) {
      emailFilter.sentAt = isAsc ? { $gt: cursorDate } : { $lt: cursorDate };
    }
  }

  const emailDocs = await emails
    .find(scoped(userId, emailFilter), { projection: { cc: 0, importedAt: 0, updatedAt: 0 } })
    .sort({ sentAt: isAsc ? 1 : -1 })
    .limit(limit + 1)
    .toArray();

  const hasMore = emailDocs.length > limit;
  const pageEmails = hasMore ? emailDocs.slice(0, limit) : emailDocs;
  const lastItem = pageEmails[pageEmails.length - 1];
  const nextCursor = lastItem?.sentAt ? lastItem.sentAt.toISOString() : null;

  const emailIds = pageEmails.map((e) => e._id);
  const analysisDocs =
    emailIds.length > 0
      ? await analysis
          .find(scoped(userId, { emailId: { $in: emailIds } }), {
            projection: { entities: 0, model: 0, error: 0 },
          })
          .toArray()
      : [];

  const analysisByEmailId = new Map(analysisDocs.map((a) => [a.emailId.toString(), a]));
  const items = pageEmails.map((e) => serializeEmailItem(e, analysisByEmailId.get(e._id.toString())));

  return NextResponse.json({
    emails: items,
    pagination: {
      hasMore,
      nextCursor: hasMore ? nextCursor : null,
      count: items.length,
    },
  });
});

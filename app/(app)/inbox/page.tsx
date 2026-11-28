import type { Metadata } from "next";
import { ObjectId, type Filter } from "mongodb";
import { auth } from "@/auth";
import { PageHeader } from "@/components/ui/page-header";
import { getCollections, scoped } from "@/lib/db/collections";
import { InboxView, type InboxEmailItem, type AccountOption, type InboxPagination } from "@/components/email/inbox-view";
import { EMAIL_CATEGORIES, type EmailCategory } from "@/constants";
import type { EmailDoc } from "@/types/models";

export const metadata: Metadata = { title: "Unified Inbox" };
export const dynamic = "force-dynamic";

const INITIAL_PAGE_SIZE = 25;

interface InboxPageProps {
  searchParams: Promise<{
    category?: string;
    accountId?: string;
    emailId?: string;
  }>;
}

export default async function InboxPage(props: InboxPageProps) {
  const session = await auth();
  const userId = new ObjectId(session!.user.id);
  const searchParams = await props.searchParams;

  const { accounts, emails, analysis } = await getCollections();

  // 1. Fetch connected accounts with sync status
  const rawAccounts = await accounts
    .find(scoped(userId, { status: { $ne: "disconnected" } }))
    .project({ _id: 1, emailAddress: 1, provider: 1, status: 1, lastSyncAt: 1, lastError: 1 })
    .toArray();

  const formattedAccounts: AccountOption[] = rawAccounts.map((a) => ({
    id: a._id.toString(),
    emailAddress: a.emailAddress,
    provider: a.provider,
    status: a.status,
    lastSyncAt: a.lastSyncAt ? new Date(a.lastSyncAt).toISOString() : null,
    lastError: a.lastError ?? null,
  }));

  // 2. Apply initial SSR filters if provided via query params
  const emailFilter: Filter<EmailDoc> = {};
  const validAccountId =
    searchParams.accountId && ObjectId.isValid(searchParams.accountId)
      ? searchParams.accountId
      : undefined;

  if (validAccountId) {
    emailFilter.accountId = new ObjectId(validAccountId);
  }

  const validCategory =
    searchParams.category && (EMAIL_CATEGORIES as readonly string[]).includes(searchParams.category)
      ? (searchParams.category as EmailCategory)
      : undefined;

  if (validCategory) {
    const matchedAnalysis = await analysis
      .find(scoped(userId, { category: validCategory }), { projection: { emailId: 1 } })
      .limit(500)
      .toArray();
    emailFilter._id = { $in: matchedAnalysis.map((a) => a.emailId) };
  }

  // 3. Fetch initial page of emails (+1 to detect pagination) with compact projections
  const rawDocs = await emails
    .find(scoped(userId, emailFilter), { projection: { cc: 0, importedAt: 0, updatedAt: 0 } })
    .sort({ sentAt: -1 })
    .limit(INITIAL_PAGE_SIZE + 1)
    .toArray();

  const hasMore = rawDocs.length > INITIAL_PAGE_SIZE;
  const pageEmails = hasMore ? rawDocs.slice(0, INITIAL_PAGE_SIZE) : rawDocs;
  const lastEmail = pageEmails[pageEmails.length - 1];

  const initialPagination: InboxPagination = {
    hasMore,
    nextCursor: hasMore && lastEmail?.sentAt ? lastEmail.sentAt.toISOString() : null,
    count: pageEmails.length,
  };

  // 4. Fetch corresponding AI analysis records
  const emailIds = pageEmails.map((e) => e._id);
  const rawAnalysis =
    emailIds.length > 0
      ? await analysis
          .find(scoped(userId, { emailId: { $in: emailIds } }), {
            projection: { entities: 0, model: 0, error: 0 },
          })
          .toArray()
      : [];

  const analysisMap = new Map(rawAnalysis.map((a) => [a.emailId.toString(), a]));

  const formattedEmails: InboxEmailItem[] = pageEmails.map((e) => {
    const ai = analysisMap.get(e._id.toString());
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
  });

  const validEmailId =
    searchParams.emailId && ObjectId.isValid(searchParams.emailId)
      ? searchParams.emailId
      : undefined;

  return (
    <>
      <PageHeader
        title="Unified Inbox"
        description="Unified stream of messages analyzed with MailMind AI classification, priority scoring, and action extraction."
      />
      <InboxView
        initialEmails={formattedEmails}
        initialPagination={initialPagination}
        accounts={formattedAccounts}
        initialCategory={validCategory}
        initialAccountId={validAccountId}
        initialEmailId={validEmailId}
      />
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ObjectId } from "mongodb";
import { ArrowLeft } from "lucide-react";
import { auth } from "@/auth";
import { getAnalysisDetail } from "@/lib/analysis/service";
import { EmailDetailPageClient } from "@/components/email/email-detail-page-client";
import type { EmailDetailData } from "@/components/email/email-detail";

export const metadata: Metadata = { title: "Email Detail" };
export const dynamic = "force-dynamic";

interface EmailDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function EmailDetailPage(props: EmailDetailPageProps) {
  const { id } = await props.params;
  if (!ObjectId.isValid(id)) {
    notFound();
  }

  const session = await auth();
  const userId = new ObjectId(session!.user.id);
  const emailId = new ObjectId(id);

  let detail;
  try {
    detail = await getAnalysisDetail(userId, emailId);
  } catch {
    notFound();
  }

  const initialEmail: EmailDetailData = {
    id: detail.email._id.toString(),
    accountId: detail.email.accountId.toString(),
    subject: detail.email.subject,
    from: detail.email.from,
    to: detail.email.to,
    cc: detail.email.cc,
    bodyText: detail.email.bodyText,
    hasHtml: detail.email.hasHtml,
    hasAttachments: detail.email.hasAttachments,
    isRead: detail.email.isRead,
    labels: detail.email.labels,
    sentAt: detail.email.sentAt.toISOString(),
    analysis: detail.analysis
      ? {
          status: detail.analysis.status,
          category: detail.analysis.category,
          categoryConfidence: detail.analysis.categoryConfidence,
          priority: detail.analysis.priority,
          importanceScore: detail.analysis.importanceScore,
          summary: detail.analysis.summary,
          sentiment: detail.analysis.sentiment,
          replyRequired: detail.analysis.replyRequired,
          spamProbability: detail.analysis.spamProbability,
          entities: detail.analysis.entities,
          model: detail.analysis.model,
          analyzedAt: detail.analysis.analyzedAt
            ? detail.analysis.analyzedAt.toISOString()
            : null,
          error: detail.analysis.error,
        }
      : null,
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
  };

  return (
    <div className="space-y-4">
      <div>
        <Link
          href="/inbox"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-ink transition-colors"
        >
          <ArrowLeft className="size-3.5" />
          Back to Unified Inbox
        </Link>
      </div>
      <EmailDetailPageClient initialEmail={initialEmail} />
    </div>
  );
}


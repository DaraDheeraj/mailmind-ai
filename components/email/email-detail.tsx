"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import {
  Sparkles,
  Calendar,
  CheckSquare,
  Clock,
  RefreshCw,
  Paperclip,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  DollarSign,
  Building,
  Link2,
  User,
  Phone,
  MailOpen,
  Mail,
  ExternalLink,
} from "lucide-react";
import { Badge, PriorityBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { separateQuotedHistory } from "@/lib/sync/normalizer";
import type { PriorityLevel } from "@/constants";

export interface EmailDetailData {
  id: string;
  accountId: string;
  subject: string;
  from: { name: string | null; address: string };
  to: string[];
  cc?: string[];
  bodyText: string;
  hasHtml: boolean;
  hasAttachments: boolean;
  isRead: boolean;
  labels: string[];
  sentAt: string;
  analysis: {
    status?: "pending" | "complete" | "failed";
    category: string | null;
    categoryConfidence: number | null;
    priority: PriorityLevel | null;
    importanceScore: number | null;
    summary: string | null;
    sentiment: "positive" | "neutral" | "negative" | null;
    replyRequired: "yes" | "no" | "uncertain" | null;
    spamProbability: number | null;
    entities?: Array<{ type: string; text: string }>;
    model?: { name: string; version: string };
    analyzedAt?: string | null;
    error?: string | null;
  } | null;
  tasks: Array<{
    id: string;
    title: string;
    description: string | null;
    dueAt: string | null;
    status: string;
    confidence?: number | null;
  }>;
  deadlines: Array<{
    id: string;
    title: string;
    dueAt: string;
    originalPhrase: string;
    confidence: number;
    status?: string;
    reminderEnabled?: boolean;
  }>;
}

interface EmailDetailProps {
  email: EmailDetailData;
  onRefresh?: () => void;
  onToggleRead?: (id: string, nextIsRead: boolean) => Promise<void> | void;
  showStandaloneLink?: boolean;
}

export function EmailDetail({
  email,
  onRefresh,
  onToggleRead,
  showStandaloneLink = true,
}: EmailDetailProps) {
  const [reanalyzing, setReanalyzing] = useState(false);
  const [togglingRead, setTogglingRead] = useState(false);
  const [showQuoted, setShowQuoted] = useState(false);
  const [reanalysisMsg, setReanalysisMsg] = useState<{ text: string; isError: boolean } | null>(null);

  const { newContent, quotedContent } = useMemo(
    () => separateQuotedHistory(email.bodyText || ""),
    [email.bodyText]
  );

  const handleReanalyze = async () => {
    try {
      setReanalyzing(true);
      setReanalysisMsg(null);
      const res = await fetch(`/api/analysis/${email.id}`, { method: "POST" });
      if (res.ok) {
        setReanalysisMsg({ text: "Re-analysis complete!", isError: false });
        if (onRefresh) onRefresh();
      } else {
        const err = await res.json().catch(() => null);
        setReanalysisMsg({
          text: err?.error?.message || "Re-analysis failed",
          isError: true,
        });
      }
    } catch {
      setReanalysisMsg({
        text: "Failed to connect to analysis service",
        isError: true,
      });
    } finally {
      setReanalyzing(false);
    }
  };

  const handleReadToggle = async () => {
    if (!onToggleRead || togglingRead) return;
    setTogglingRead(true);
    try {
      await onToggleRead(email.id, !email.isRead);
    } finally {
      setTogglingRead(false);
    }
  };

  const ai = email.analysis;
  const isHighSpamRisk =
    ai?.category === "Spam" || (ai?.spamProbability !== null && ai?.spamProbability !== undefined && ai.spamProbability >= 0.7);

  return (
    <div className="min-w-0 space-y-5 p-4 sm:p-6 bg-surface rounded-lg border border-line">
      {/* Header */}
      <div className="border-b border-line pb-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 min-w-0">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              {!email.isRead && (
                <span className="size-2 rounded-full bg-accent shrink-0" title="Unread" />
              )}
              <h1 className="min-w-0 flex-1 text-lg font-semibold text-ink break-words [overflow-wrap:anywhere]">
                {email.subject || "(No Subject)"}
              </h1>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {email.hasAttachments && (
              <span className="inline-flex items-center gap-1 text-xs text-muted">
                <Paperclip className="size-3.5" /> Attachment
              </span>
            )}
            <span className="text-xs text-muted">
              {new Date(email.sentAt).toLocaleString()}
            </span>
            {onToggleRead && (
              <Button
                size="sm"
                variant="secondary"
                onClick={handleReadToggle}
                disabled={togglingRead}
                className="h-7 px-2.5 text-xs gap-1"
                title={email.isRead ? "Mark as unread" : "Mark as read"}
              >
                {email.isRead ? <Mail className="size-3" /> : <MailOpen className="size-3" />}
                {email.isRead ? "Mark unread" : "Mark read"}
              </Button>
            )}
            {showStandaloneLink && (
              <Link
                href={`/inbox/${email.id}`}
                className="inline-flex items-center gap-1 text-xs text-accent hover:underline ml-1"
                title="Open full email page"
              >
                <ExternalLink className="size-3.5" />
              </Link>
            )}
          </div>
        </div>

        <div className="mt-3 min-w-0 text-xs text-muted space-y-1 break-words [overflow-wrap:anywhere]">
          <p>
            <strong className="text-ink font-medium">From:</strong>{" "}
            {email.from.name ? `${email.from.name} <${email.from.address}>` : email.from.address}
          </p>
          {email.to.length > 0 && (
            <p>
              <strong className="text-ink font-medium">To:</strong> {email.to.join(", ")}
            </p>
          )}
          {email.cc && email.cc.length > 0 && (
            <p>
              <strong className="text-ink font-medium">Cc:</strong> {email.cc.join(", ")}
            </p>
          )}
        </div>
      </div>

      {/* Spam / Security Warning */}
      {isHighSpamRisk && (
        <div className="flex items-start gap-2.5 rounded-lg border border-signal/40 bg-signal/10 p-3 text-xs text-signal">
          <AlertTriangle className="size-4 shrink-0 mt-0.5" />
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <p className="font-semibold">Potential Spam or Phishing Detected</p>
            <p className="opacity-90 mt-0.5">
              MailMind AI flagged this message with {Math.round((ai?.spamProbability ?? 0.9) * 100)}% risk probability. Exercise caution with links or requests.
            </p>
          </div>
        </div>
      )}

      {/* AI Intelligence Section */}
      <div className="min-w-0 rounded-lg border border-accent/25 bg-accent/5 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-accent font-semibold text-sm">
            <Sparkles className="size-4" />
            <span>MailMind AI Analysis</span>
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={handleReanalyze}
            disabled={reanalyzing}
            className="text-xs gap-1.5 h-7 px-2"
          >
            <RefreshCw className={`size-3 ${reanalyzing ? "animate-spin" : ""}`} />
            {reanalyzing ? "Analyzing..." : "Re-analyze"}
          </Button>
        </div>

        {reanalysisMsg && (
          <p className={`text-xs font-medium ${reanalysisMsg.isError ? "text-signal" : "text-accent"}`}>
            {reanalysisMsg.text}
          </p>
        )}

        {ai?.status === "failed" ? (
          <div className="text-xs text-signal flex flex-wrap items-center justify-between gap-2 bg-signal/5 p-3 rounded border border-signal/30">
            <div className="flex min-w-0 items-start gap-2 [overflow-wrap:anywhere]">
              <AlertTriangle className="size-4 shrink-0 mt-0.5" />
              <span className="min-w-0">Analysis failed: {ai.error || "Unexpected error during NLP processing."}</span>
            </div>
            <Button size="sm" variant="secondary" onClick={handleReanalyze} disabled={reanalyzing} className="h-7 text-xs">
              Retry
            </Button>
          </div>
        ) : ai && ai.status !== "pending" ? (
          <div className="space-y-3">
            {/* Badges */}
            <div className="flex flex-wrap items-center gap-2">
              {ai.category && (
                <Badge tone="accent">
                  {ai.category}
                  {ai.categoryConfidence ? ` (${Math.round(ai.categoryConfidence * 100)}%)` : ""}
                </Badge>
              )}
              {ai.priority && <PriorityBadge priority={ai.priority} />}
              {ai.importanceScore !== null && (
                <Badge tone="neutral">Importance: {ai.importanceScore}/100</Badge>
              )}
              {ai.sentiment && (
                <Badge
                  tone={
                    ai.sentiment === "positive"
                      ? "accent"
                      : ai.sentiment === "negative"
                      ? "signal"
                      : "neutral"
                  }
                >
                  {ai.sentiment.charAt(0).toUpperCase() + ai.sentiment.slice(1)} Tone
                </Badge>
              )}
              {ai.replyRequired && (
                <Badge tone={ai.replyRequired === "yes" ? "caution" : "neutral"}>
                  {ai.replyRequired === "yes"
                    ? "Reply Required"
                    : ai.replyRequired === "uncertain"
                    ? "Reply Uncertain"
                    : "No Reply Needed"}
                </Badge>
              )}
            </div>

            {/* AI Summary */}
            {ai.summary && (
              <div className="min-w-0 text-xs sm:text-sm text-ink/90 bg-surface/80 rounded p-3 border border-line">
                <p className="font-medium text-xs text-muted mb-1 uppercase tracking-wider">
                  AI Executive Summary
                </p>
                <p className="leading-relaxed break-words [overflow-wrap:anywhere]">{ai.summary}</p>
              </div>
            )}

            {/* Extracted Tasks */}
            {email.tasks.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-ink flex items-center gap-1.5">
                    <CheckSquare className="size-3.5 text-accent" />
                    Action Items ({email.tasks.length})
                  </p>
                  <Link href="/tasks" className="text-[11px] text-accent hover:underline">
                    Manage in Tasks
                  </Link>
                </div>
                <ul className="space-y-1">
                  {email.tasks.map((task) => (
                    <li
                      key={task.id}
                      className="text-xs flex flex-wrap sm:flex-nowrap items-start justify-between gap-2 bg-surface/60 rounded p-2 border border-line"
                    >
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        <span className="mt-1.5 size-1.5 rounded-full bg-accent shrink-0" />
                        <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{task.title}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Badge tone="neutral" className="text-[10px] py-0 capitalize">
                          {task.status}
                        </Badge>
                        {task.dueAt && (
                          <span className="text-[11px] text-muted">
                            Due: {new Date(task.dueAt).toLocaleDateString()}
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Extracted Deadlines */}
            {email.deadlines.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-ink flex items-center gap-1.5">
                  <Calendar className="size-3.5 text-caution" />
                  Detected Deadlines ({email.deadlines.length})
                </p>
                <ul className="space-y-1">
                  {email.deadlines.map((dl) => (
                    <li
                      key={dl.id}
                      className="text-xs flex flex-wrap items-center justify-between gap-2 bg-surface/60 rounded p-2 border border-line"
                    >
                      <div className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                        <span className="font-medium text-ink">{dl.title}</span>
                        <span className="text-[11px] text-muted ml-2">
                          ("{dl.originalPhrase}")
                        </span>
                      </div>
                      <span className="text-[11px] text-caution font-medium shrink-0">
                        {new Date(dl.dueAt).toLocaleDateString()}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Entities */}
            {ai.entities && ai.entities.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] text-muted mr-1">Entities:</span>
                {ai.entities.slice(0, 8).map((ent, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 text-[11px] bg-ink/5 px-2 py-0.5 rounded border border-line max-w-full min-w-0 truncate"
                    title={`${ent.type}: ${ent.text}`}
                  >
                    {ent.type === "money" && <DollarSign className="size-3 text-emerald-500 shrink-0" />}
                    {ent.type === "organization" && <Building className="size-3 text-blue-500 shrink-0" />}
                    {ent.type === "url" && <Link2 className="size-3 text-accent shrink-0" />}
                    {ent.type === "person" && <User className="size-3 text-indigo-500 shrink-0" />}
                    {ent.type === "phone" && <Phone className="size-3 text-muted shrink-0" />}
                    <span className="truncate">{ent.text}</span>
                  </span>
                ))}
              </div>
            )}

            {ai.analyzedAt && (
              <p className="text-[10px] text-muted pt-1">
                Analyzed {new Date(ai.analyzedAt).toLocaleString()}
                {ai.model?.name ? ` • ${ai.model.name}` : ""}
              </p>
            )}
          </div>
        ) : (
          <div className="text-xs text-muted flex items-center gap-2">
            <Clock className="size-4 animate-spin text-accent" />
            <span>AI analysis is pending for this message. Click Re-analyze to process immediately.</span>
          </div>
        )}
      </div>

      {/* Clean Original Message Body */}
      <div className="min-w-0 space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
          Original Message
        </h3>
        <div className="min-w-0 rounded border border-line p-4 text-sm font-sans whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-relaxed text-ink bg-paper/40">
          {newContent || email.bodyText || "(Empty message body)"}
        </div>

        {quotedContent && (
          <div className="pt-1">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setShowQuoted((prev) => !prev)}
              className="h-7 px-2 text-xs text-muted gap-1"
            >
              {showQuoted ? (
                <>
                  <ChevronUp className="size-3.5" /> Hide quoted history
                </>
              ) : (
                <>
                  <ChevronDown className="size-3.5" /> Show quoted history
                </>
              )}
            </Button>
            {showQuoted && (
              <div className="mt-2 min-w-0 rounded border border-dashed border-line p-3 text-xs font-sans whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-relaxed text-muted bg-paper/30">
                {quotedContent}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

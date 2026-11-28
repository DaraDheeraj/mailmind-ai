import type { EmailCategory, PriorityLevel } from "@/constants";
import type { AccountStatus } from "@/types/models";

export type InboxSortOption = "date_desc" | "date_asc" | "importance_desc" | "importance_asc";

export interface InboxEmailAnalysisSummary {
  status?: "pending" | "complete" | "failed";
  category: EmailCategory | null;
  categoryConfidence: number | null;
  priority: PriorityLevel | null;
  importanceScore: number | null;
  summary: string | null;
  sentiment: "positive" | "neutral" | "negative" | null;
  replyRequired: "yes" | "no" | "uncertain" | null;
  spamProbability: number | null;
}

export interface InboxEmailItem {
  id: string;
  accountId: string;
  providerMessageId: string;
  threadId?: string | null;
  from: { name: string | null; address: string };
  to: string[];
  subject: string;
  snippet: string;
  hasHtml: boolean;
  hasAttachments: boolean;
  isRead: boolean;
  labels: string[];
  sentAt: string;
  analysis: InboxEmailAnalysisSummary | null;
}

export interface AccountOption {
  id: string;
  emailAddress: string;
  provider: string;
  status?: AccountStatus;
  lastSyncAt?: string | null;
  lastError?: string | null;
}

export interface InboxPagination {
  hasMore: boolean;
  nextCursor: string | null;
  count: number;
}

/** Escapes special regular expression characters for safe MongoDB $regex matching. */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}


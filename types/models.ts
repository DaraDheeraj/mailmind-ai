import type { ObjectId } from "mongodb";
import type { EmailCategory, PriorityLevel, ProviderId } from "@/constants";

/** Every user-owned document carries `userId`; all queries must be scoped by it. */

export interface UserDoc {
  _id: ObjectId;
  email: string;
  name: string | null;
  image: string | null;
  authProvider: "google";
  providerAccountId: string;
  createdAt: Date;
  updatedAt: Date;
  lastLoginAt: Date;
}

export type AccountStatus = "connected" | "needs_reauth" | "syncing" | "error" | "disconnected";

export interface ConnectedAccountDoc {
  _id: ObjectId;
  userId: ObjectId;
  provider: ProviderId;
  emailAddress: string;
  authType: "oauth" | "app_password";
  /** AES-256-GCM ciphertext (lib/utils/crypto). Never returned to the browser. */
  encryptedCredentials: string;
  scopes: string[];
  status: AccountStatus;
  syncEnabled: boolean;
  lastSyncAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Original provider data. Analysis is stored separately in EmailAnalysisDoc. */
export interface EmailDoc {
  _id: ObjectId;
  userId: ObjectId;
  accountId: ObjectId;
  providerMessageId: string;
  threadId: string | null;
  from: { name: string | null; address: string };
  to: string[];
  cc: string[];
  subject: string;
  bodyText: string;
  hasHtml: boolean;
  labels: string[];
  isRead: boolean;
  hasAttachments: boolean;
  sentAt: Date;
  importedAt: Date;
  updatedAt: Date;
}

export interface EvidenceSpan {
  text: string;
  start: number;
  end: number;
}

export interface EmailAnalysisDoc {
  _id: ObjectId;
  userId: ObjectId;
  emailId: ObjectId;
  status: "pending" | "complete" | "failed";
  category: EmailCategory | null;
  categoryConfidence: number | null;
  importanceScore: number | null;
  priority: PriorityLevel | null;
  summary: string | null;
  sentiment: "positive" | "neutral" | "negative" | null;
  replyRequired: "yes" | "no" | "uncertain" | null;
  spamProbability: number | null;
  entities: { type: string; text: string; start: number; end: number }[];
  model: { name: string; version: string; promptVersion?: string };
  analyzedAt: Date | null;
  error: string | null;
}

export interface EmailChunkDoc {
  _id: ObjectId;
  userId: ObjectId;
  accountId: ObjectId;
  emailId: ObjectId;
  threadId: string | null;
  chunkIndex: number;
  text: string;
  embedding: number[];
  embeddingModel: string;
  category: EmailCategory | null;
  sentAt: Date;
}

export interface TaskDoc {
  _id: ObjectId;
  userId: ObjectId;
  emailId: ObjectId | null;
  title: string;
  description: string | null;
  dueAt: Date | null;
  timezone: string | null;
  priority?: PriorityLevel;
  status: "suggested" | "pending" | "done" | "dismissed";
  confidence: number | null;
  evidence: EvidenceSpan | null;
  /** Idempotency key so analysis retries never duplicate tasks. */
  dedupeKey: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface NotificationDoc {
  _id: ObjectId;
  userId: ObjectId;
  kind: "deadline_upcoming" | "deadline_overdue" | "task_upcoming" | "task_overdue";
  title: string;
  message: string;
  emailId: ObjectId | null;
  taskId: ObjectId | null;
  deadlineId: ObjectId | null;
  dueAt: Date;
  timezone: string;
  read: boolean;
  /** Prevents duplicate notifications across scheduled reminder runs and retries. */
  dedupeKey: string;
  createdAt: Date;
}

export interface DeadlineDoc {
  _id: ObjectId;
  userId: ObjectId;
  emailId: ObjectId;
  title: string;
  dueAt: Date;
  timezone: string;
  originalPhrase: string;
  confidence: number;
  status: "candidate" | "confirmed" | "dismissed";
  reminderEnabled: boolean;
  dedupeKey: string;
  createdAt: Date;
}

export interface SyncJobDoc {
  _id: ObjectId;
  userId: ObjectId;
  accountId: ObjectId;
  kind: "initial" | "incremental";
  status: "queued" | "running" | "completed" | "failed";
  cursor: string | null;
  importedCount: number;
  startedAt: Date | null;
  finishedAt: Date | null;
  error: string | null;
}

export interface ConversationDoc {
  _id: ObjectId;
  userId: ObjectId;
  title: string;
  messages: { role: "user" | "assistant"; content: string; sourceEmailIds: ObjectId[]; at: Date }[];
  createdAt: Date;
  updatedAt: Date;
}

export interface AuditEventDoc {
  _id: ObjectId;
  userId: ObjectId | null;
  action: string;
  resource?: string;
  meta?: Record<string, string | number | boolean | null>;
  at: Date;
}

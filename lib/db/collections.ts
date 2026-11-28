import type { Collection, Db, Filter, ObjectId, Document } from "mongodb";
import { getDb } from "@/lib/db/mongodb";
import type {
  AuditEventDoc, ConnectedAccountDoc, ConversationDoc, DeadlineDoc, EmailAnalysisDoc,
  EmailChunkDoc, EmailDoc, NotificationDoc, SyncJobDoc, TaskDoc, UserDoc,
} from "@/types/models";

export const COLLECTION_NAMES = {
  users: "users",
  accounts: "connected_accounts",
  emails: "emails",
  analysis: "email_analysis",
  chunks: "email_chunks",
  tasks: "tasks",
  deadlines: "deadlines",
  notifications: "notifications",
  syncJobs: "sync_jobs",
  conversations: "conversations",
  audit: "audit_events",
} as const;

export function collectionsFor(db: Db) {
  const n = COLLECTION_NAMES;
  return {
    users: db.collection<UserDoc>(n.users),
    accounts: db.collection<ConnectedAccountDoc>(n.accounts),
    emails: db.collection<EmailDoc>(n.emails),
    analysis: db.collection<EmailAnalysisDoc>(n.analysis),
    chunks: db.collection<EmailChunkDoc>(n.chunks),
    tasks: db.collection<TaskDoc>(n.tasks),
    deadlines: db.collection<DeadlineDoc>(n.deadlines),
    notifications: db.collection<NotificationDoc>(n.notifications),
    syncJobs: db.collection<SyncJobDoc>(n.syncJobs),
    conversations: db.collection<ConversationDoc>(n.conversations),
    audit: db.collection<AuditEventDoc>(n.audit),
  };
}
export type Collections = ReturnType<typeof collectionsFor>;

export async function getCollections(): Promise<Collections> {
  return collectionsFor(await getDb());
}

/**
 * Tenant isolation helper: every query on a user-owned collection must go through
 * this so `userId` is always part of the filter (it overrides any caller-supplied value).
 */
export function scoped<T extends Document>(userId: ObjectId, filter: Filter<T> = {}): Filter<T> {
  return { ...filter, userId } as Filter<T>;
}

export type UserOwned = Collection<{ userId: ObjectId } & Document>;

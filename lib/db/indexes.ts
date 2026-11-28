import type { Db, IndexDescription } from "mongodb";
import { COLLECTION_NAMES as N } from "@/lib/db/collections";
import { EMBEDDING_DIMENSIONS } from "@/constants";

export const INDEX_SPECS: Record<string, IndexDescription[]> = {
  [N.users]: [
    { key: { email: 1 }, name: "email_unique", unique: true },
    { key: { authProvider: 1, providerAccountId: 1 }, name: "provider_identity_unique", unique: true },
  ],
  [N.accounts]: [
    { key: { userId: 1, provider: 1, emailAddress: 1 }, name: "user_account_unique", unique: true },
    { key: { userId: 1, status: 1 }, name: "user_status" },
  ],
  [N.emails]: [
    { key: { accountId: 1, providerMessageId: 1 }, name: "account_message_unique", unique: true },
    { key: { userId: 1, sentAt: -1 }, name: "user_sent" },
    { key: { userId: 1, isRead: 1, sentAt: -1 }, name: "user_read_sent" },
    { key: { userId: 1, threadId: 1 }, name: "user_thread" },
    { key: { userId: 1, accountId: 1, sentAt: -1 }, name: "user_account_sent" },
  ],
  [N.analysis]: [
    { key: { emailId: 1 }, name: "email_unique", unique: true },
    { key: { userId: 1, category: 1, priority: 1 }, name: "user_category_priority" },
    { key: { userId: 1, importanceScore: -1 }, name: "user_importance" },
    { key: { userId: 1, status: 1 }, name: "user_status" },
  ],
  [N.chunks]: [
    { key: { emailId: 1, chunkIndex: 1 }, name: "email_chunk_unique", unique: true },
    { key: { userId: 1, accountId: 1 }, name: "user_account" },
    { key: { userId: 1, category: 1 }, name: "user_category" },
  ],
  [N.tasks]: [
    { key: { userId: 1, dedupeKey: 1 }, name: "user_dedupe_unique", unique: true },
    { key: { userId: 1, status: 1, dueAt: 1 }, name: "user_status_due" },
    { key: { status: 1, dueAt: 1 }, name: "task_reminder_scan" },
  ],
  [N.deadlines]: [
    { key: { userId: 1, dedupeKey: 1 }, name: "user_dedupe_unique", unique: true },
    { key: { userId: 1, dueAt: 1 }, name: "user_due" },
    { key: { status: 1, reminderEnabled: 1, dueAt: 1 }, name: "deadline_reminder_scan" },
  ],
  [N.notifications]: [
    { key: { userId: 1, dedupeKey: 1 }, name: "user_dedupe_unique", unique: true },
    { key: { userId: 1, read: 1, createdAt: -1 }, name: "user_read_created" },
  ],
  [N.syncJobs]: [{ key: { userId: 1, accountId: 1, startedAt: -1 }, name: "user_account_started" }],
  [N.conversations]: [{ key: { userId: 1, updatedAt: -1 }, name: "user_updated" }],
  [N.audit]: [{ key: { userId: 1, at: -1 }, name: "user_at" }],
};

export const VECTOR_INDEX_NAME = "email_chunks_vector";

export const VECTOR_INDEX_DEFINITION = {
  fields: [
    { type: "vector", path: "embedding", numDimensions: EMBEDDING_DIMENSIONS, similarity: "cosine" },
    { type: "filter", path: "userId" },
    { type: "filter", path: "accountId" },
    { type: "filter", path: "category" },
    { type: "filter", path: "sentAt" },
  ],
};

export async function ensureIndexes(db: Db): Promise<void> {
  for (const [name, specs] of Object.entries(INDEX_SPECS)) {
    await db.collection(name).createIndexes(specs);
  }
}

/** Atlas-only. Resolves to false (no throw) when the cluster does not support search indexes. */
export async function ensureVectorIndex(db: Db): Promise<boolean> {
  const coll = db.collection(N.chunks);
  try {
    const existing = await coll.listSearchIndexes(VECTOR_INDEX_NAME).toArray();
    if (existing.length > 0) return true;
    await coll.createSearchIndex({ name: VECTOR_INDEX_NAME, type: "vectorSearch", definition: VECTOR_INDEX_DEFINITION });
    return true;
  } catch {
    return false;
  }
}

import type { ObjectId } from "mongodb";
import { getCollections } from "@/lib/db/collections";
import type { EmailDoc } from "@/types/models";

export interface UpsertEmailResult {
  emailId: ObjectId;
  isNew: boolean;
}

/**
 * Idempotently upserts an email document into MongoDB Atlas.
 * Prevents duplicates by relying on the unique index on { accountId, providerMessageId }.
 */
export async function upsertNormalizedEmail(doc: Omit<EmailDoc, "_id">): Promise<UpsertEmailResult> {
  const { emails } = await getCollections();
  const now = new Date();

  const filter = {
    accountId: doc.accountId,
    providerMessageId: doc.providerMessageId,
  };

  const update = {
    $setOnInsert: {
      userId: doc.userId,
      accountId: doc.accountId,
      providerMessageId: doc.providerMessageId,
      threadId: doc.threadId,
      from: doc.from,
      to: doc.to,
      cc: doc.cc,
      subject: doc.subject,
      bodyText: doc.bodyText,
      hasHtml: doc.hasHtml,
      hasAttachments: doc.hasAttachments,
      sentAt: doc.sentAt,
      importedAt: now,
    },
    $set: {
      labels: doc.labels,
      isRead: doc.isRead,
      updatedAt: now,
    },
  };

  const res = await emails.findOneAndUpdate(filter, update, {
    upsert: true,
    returnDocument: "after",
  });

  if (!res) {
    throw new Error("Failed to upsert email document");
  }

  // If importedAt and updatedAt are within 1 second, it was freshly inserted
  const isNew = Math.abs(res.importedAt.getTime() - res.updatedAt.getTime()) < 1000;

  return {
    emailId: res._id,
    isNew,
  };
}

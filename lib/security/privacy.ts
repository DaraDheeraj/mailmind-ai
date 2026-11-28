import { ObjectId } from "mongodb";
import { getCollections, scoped } from "@/lib/db/collections";
import { notFound } from "@/lib/errors";
import { decryptCredentials } from "@/lib/providers/credentials";
import { GmailProviderAdapter } from "@/lib/providers/gmail";
import { logAuditEvent } from "@/lib/security/audit";
import { logger } from "@/lib/logger";

export interface UserDataExport {
  exportedAt: string;
  version: "1.0";
  user: {
    id: string;
    email: string;
    name: string | null;
    createdAt: string;
    lastLoginAt: string;
  };
  connectedAccounts: Array<{
    id: string;
    provider: string;
    emailAddress: string;
    authType: string;
    scopes: string[];
    status: string;
    syncEnabled: boolean;
    lastSyncAt: string | null;
    createdAt: string;
  }>;
  emails: Array<{
    id: string;
    accountId: string;
    subject: string;
    from: { name: string | null; address: string };
    to: string[];
    cc: string[];
    bodyText: string;
    sentAt: string;
    importedAt: string;
  }>;
  analysis: Array<Record<string, unknown>>;
  tasks: Array<Record<string, unknown>>;
  deadlines: Array<Record<string, unknown>>;
  notifications: Array<Record<string, unknown>>;
  conversations: Array<Record<string, unknown>>;
  securityAuditLog: Array<Record<string, unknown>>;
}

/**
 * Exports all user-owned application data while strictly stripping encrypted OAuth credentials.
 */
export async function exportUserData(userId: ObjectId): Promise<UserDataExport> {
  const cols = await getCollections();
  const user = await cols.users.findOne(
    { _id: userId },
    { projection: { email: 1, name: 1, createdAt: 1, lastLoginAt: 1 } }
  );
  if (!user) throw notFound("User not found");

  const [accounts, emails, analysis, tasks, deadlines, notifications, conversations, audit] =
    await Promise.all([
      cols.accounts
        .find(scoped(userId), { projection: { encryptedCredentials: 0 } })
        .toArray(),
      cols.emails.find(scoped(userId)).sort({ sentAt: -1 }).toArray(),
      cols.analysis.find(scoped(userId)).toArray(),
      cols.tasks.find(scoped(userId)).toArray(),
      cols.deadlines.find(scoped(userId)).toArray(),
      cols.notifications.find(scoped(userId)).sort({ createdAt: -1 }).toArray(),
      cols.conversations.find(scoped(userId)).sort({ updatedAt: -1 }).toArray(),
      cols.audit.find(scoped(userId)).sort({ at: -1 }).limit(100).toArray(),
    ]);

  await logAuditEvent(userId, "user.data_exported", "user_data", {
    emailCount: emails.length,
    taskCount: tasks.length,
    deadlineCount: deadlines.length,
  });

  return {
    exportedAt: new Date().toISOString(),
    version: "1.0",
    user: {
      id: user._id.toString(),
      email: user.email,
      name: user.name,
      createdAt: user.createdAt.toISOString(),
      lastLoginAt: user.lastLoginAt.toISOString(),
    },
    connectedAccounts: accounts.map((a) => ({
      id: a._id.toString(),
      provider: a.provider,
      emailAddress: a.emailAddress,
      authType: a.authType,
      scopes: a.scopes,
      status: a.status,
      syncEnabled: a.syncEnabled,
      lastSyncAt: a.lastSyncAt ? a.lastSyncAt.toISOString() : null,
      createdAt: a.createdAt.toISOString(),
    })),
    emails: emails.map((e) => ({
      id: e._id.toString(),
      accountId: e.accountId.toString(),
      subject: e.subject,
      from: e.from,
      to: e.to,
      cc: e.cc,
      bodyText: e.bodyText,
      sentAt: e.sentAt.toISOString(),
      importedAt: e.importedAt.toISOString(),
    })),
    analysis: analysis.map((a) => ({
      id: a._id.toString(),
      emailId: a.emailId.toString(),
      status: a.status,
      category: a.category,
      priority: a.priority,
      importanceScore: a.importanceScore,
      summary: a.summary,
      sentiment: a.sentiment,
      replyRequired: a.replyRequired,
      spamProbability: a.spamProbability,
      analyzedAt: a.analyzedAt ? a.analyzedAt.toISOString() : null,
    })),
    tasks: tasks.map((t) => ({
      id: t._id.toString(),
      emailId: t.emailId ? t.emailId.toString() : null,
      title: t.title,
      description: t.description,
      priority: t.priority ?? "Medium",
      status: t.status,
      dueAt: t.dueAt ? t.dueAt.toISOString() : null,
      timezone: t.timezone,
      createdAt: t.createdAt.toISOString(),
    })),
    deadlines: deadlines.map((d) => ({
      id: d._id.toString(),
      emailId: d.emailId.toString(),
      title: d.title,
      dueAt: d.dueAt.toISOString(),
      timezone: d.timezone,
      status: d.status,
      reminderEnabled: d.reminderEnabled,
    })),
    notifications: notifications.map((n) => ({
      id: n._id.toString(),
      kind: n.kind,
      title: n.title,
      message: n.message,
      dueAt: n.dueAt.toISOString(),
      read: n.read,
      createdAt: n.createdAt.toISOString(),
    })),
    conversations: conversations.map((c) => ({
      id: c._id.toString(),
      title: c.title,
      messages: c.messages.map((m) => ({
        role: m.role,
        content: m.content,
        at: m.at.toISOString(),
      })),
    })),
    securityAuditLog: audit.map((ev) => ({
      id: ev._id.toString(),
      action: ev.action,
      resource: ev.resource ?? null,
      at: ev.at.toISOString(),
    })),
  };
}

/**
 * Revokes all connected OAuth credentials and deletes synced emails, vectors,
 * AI analysis, tasks, deadlines, notifications, sync jobs, and chat conversations.
 */
export async function purgeUserEmailData(userId: ObjectId): Promise<{
  deletedEmails: number;
  deletedAccounts: number;
  deletedTasks: number;
  deletedDeadlines: number;
}> {
  const cols = await getCollections();
  const userAccounts = await cols.accounts.find(scoped(userId)).toArray();

  // Best-effort remote OAuth token revocation before wiping database records
  for (const acc of userAccounts) {
    if (!acc.encryptedCredentials) continue;
    try {
      const creds = decryptCredentials(acc.encryptedCredentials);
      if (acc.provider === "gmail") {
        const adapter = new GmailProviderAdapter();
        const tokenToRevoke = creds.tokens.refreshToken || creds.tokens.accessToken;
        if (tokenToRevoke) {
          await adapter.revokeToken(tokenToRevoke);
        }
      }
    } catch (err) {
      logger.warn("privacy.revoke_during_purge_failed", {
        accountId: acc._id.toString(),
        err,
      });
    }
  }

  const [emailDel, accDel, , , taskDel, dlDel] = await Promise.all([
    cols.emails.deleteMany(scoped(userId)),
    cols.accounts.deleteMany(scoped(userId)),
    cols.analysis.deleteMany(scoped(userId)),
    cols.chunks.deleteMany(scoped(userId)),
    cols.tasks.deleteMany(scoped(userId)),
    cols.deadlines.deleteMany(scoped(userId)),
    cols.notifications.deleteMany(scoped(userId)),
    cols.conversations.deleteMany(scoped(userId)),
    cols.syncJobs.deleteMany(scoped(userId)),
  ]);

  await logAuditEvent(userId, "user.data_purged", "user_data", {
    deletedEmails: emailDel.deletedCount,
    deletedAccounts: accDel.deletedCount,
  });

  return {
    deletedEmails: emailDel.deletedCount,
    deletedAccounts: accDel.deletedCount,
    deletedTasks: taskDel.deletedCount,
    deletedDeadlines: dlDel.deletedCount,
  };
}

/**
 * Permanently deletes all user data, audit trail, and the user account record.
 */
export async function deleteUserAccount(userId: ObjectId): Promise<void> {
  await purgeUserEmailData(userId);
  const cols = await getCollections();

  await Promise.all([
    cols.audit.deleteMany(scoped(userId)),
    cols.users.deleteOne({ _id: userId }),
  ]);

  logger.info("privacy.account_deleted", { userId: userId.toString() });
}


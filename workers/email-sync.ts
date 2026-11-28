import { ObjectId } from "mongodb";
import { inngest } from "@/workers/client";
import { getCollections, scoped } from "@/lib/db/collections";
import { logger } from "@/lib/logger";
import { GmailProviderAdapter } from "@/lib/providers/gmail";
import { getFreshAccessToken } from "@/lib/providers/credentials";
import { normalizeEmail } from "@/lib/sync/normalizer";
import { upsertNormalizedEmail } from "@/lib/sync/deduplicator";
import { mapWithConcurrency } from "@/lib/perf/concurrency";
import { measureAsync } from "@/lib/perf/metrics";

export const emailSyncInitial = inngest.createFunction(
  {
    id: "email-sync-initial",
    triggers: [{ event: "email/sync.initial" }],
    concurrency: {
      limit: 2,
      key: "event.data.accountId",
    },
    retries: 3,
  },
  async ({ event, step }) => {
    const { accountId, userId, cursor, pageCount = 0 } = event.data as {
      accountId: string;
      userId: string;
      cursor?: string;
      pageCount?: number;
    };

    // 1. Verify account existence and active status
    const account = await step.run("load-account", async () => {
      const { accounts } = await getCollections();
      const doc = await accounts.findOne(
        scoped(new ObjectId(userId), { _id: new ObjectId(accountId) })
      );
      if (!doc || doc.status === "disconnected") return null;
      return {
        id: doc._id.toString(),
        userId: doc.userId.toString(),
        provider: doc.provider,
        emailAddress: doc.emailAddress,
        status: doc.status,
      };
    });

    if (!account) {
      logger.warn("email_sync.aborted_account_invalid", { accountId, userId });
      return { status: "aborted", reason: "Account not found or disconnected" };
    }

    // 2. Obtain fresh access token
    const accessToken = await step.run("get-fresh-token", async () => {
      const { accounts } = await getCollections();
      const fullDoc = await accounts.findOne({ _id: new ObjectId(accountId) });
      if (!fullDoc) throw new Error("Account vanished");
      return getFreshAccessToken(fullDoc);
    });

    // 3. Mark sync job in progress
    await step.run("record-sync-start", async () => {
      const { syncJobs } = await getCollections();
      await syncJobs.updateOne(
        scoped(new ObjectId(userId), {
          accountId: new ObjectId(accountId),
          kind: "initial",
          status: { $in: ["queued", "running"] },
        }),
        {
          $set: { status: "running", startedAt: new Date() },
          $setOnInsert: {
            userId: new ObjectId(userId),
            accountId: new ObjectId(accountId),
            kind: "initial",
            cursor: cursor || null,
            importedCount: 0,
            error: null,
            finishedAt: null,
          },
        },
        { upsert: true }
      );
    });

    // 4. Fetch bounded page of message IDs from Gmail API
    const pageResult = await step.run("fetch-message-ids", async () => {
      const adapter = new GmailProviderAdapter();
      return adapter.listMessageIds(accessToken, {
        pageToken: cursor,
        maxResults: 25, // Bounded batch for serverless predictability
      });
    });

    // 5. Ingest and deduplicate each message in the batch with bounded concurrency
    const ingestionSummary = await step.run("ingest-messages", async () => {
      return measureAsync("worker.sync_initial_ingest", async () => {
        const adapter = new GmailProviderAdapter();
        const userObjectId = new ObjectId(userId);
        const accountObjectId = new ObjectId(accountId);
        const { emails, syncJobs } = await getCollections();

        // Skip re-fetching raw payloads from Gmail for messages already persisted
        const existing =
          pageResult.messageIds.length > 0
            ? await emails
                .find(
                  scoped(userObjectId, {
                    accountId: accountObjectId,
                    providerMessageId: { $in: pageResult.messageIds },
                  }),
                  { projection: { providerMessageId: 1 } }
                )
                .toArray()
            : [];
        const existingSet = new Set(existing.map((e) => e.providerMessageId));
        const missingIds = pageResult.messageIds.filter((id) => !existingSet.has(id));

        const settled = await mapWithConcurrency(missingIds, 5, async (messageId) => {
          const rawMessage = await adapter.fetchMessage(accessToken, messageId);
          const normalized = normalizeEmail({
            userId: userObjectId,
            accountId: accountObjectId,
            raw: rawMessage,
          });
          return upsertNormalizedEmail(normalized);
        });

        const newEmailIds: string[] = [];
        let imported = 0;

        for (let i = 0; i < settled.length; i++) {
          const r = settled[i]!;
          if (r.status === "fulfilled") {
            imported++;
            if (r.value.isNew) {
              newEmailIds.push(r.value.emailId.toString());
            }
          } else {
            logger.warn("email_sync.single_message_failed", {
              messageId: missingIds[i],
              err: r.reason,
            });
          }
        }

        await syncJobs.updateOne(
          scoped(userObjectId, { accountId: accountObjectId, kind: "initial" }),
          {
            $inc: { importedCount: imported },
            $set: { cursor: pageResult.nextPageToken || null },
          }
        );

        return { imported, newEmailIds };
      });
    });

    // 6. Queue AI analysis for newly imported emails (connecting to Phase 5)
    if (ingestionSummary.newEmailIds.length > 0) {
      await step.run("queue-ai-analysis", async () => {
        await inngest.send({
          name: "email/analyze.batch",
          data: {
            userId,
            emailIds: ingestionSummary.newEmailIds,
          },
        });
      });
    }

    // 7. Check if there are further pages to import
    if (pageResult.nextPageToken && pageCount < 20) {
      // Trigger next batch step asynchronously
      await step.run("schedule-next-batch", async () => {
        await inngest.send({
          name: "email/sync.initial",
          data: {
            accountId,
            userId,
            cursor: pageResult.nextPageToken,
            pageCount: pageCount + 1,
          },
        });
      });
      return { status: "partial", imported: ingestionSummary.imported, nextPage: true };
    }

    // 8. Mark sync complete and update account timestamp
    await step.run("mark-sync-complete", async () => {
      const { syncJobs, accounts } = await getCollections();
      const userObjectId = new ObjectId(userId);
      const accountObjectId = new ObjectId(accountId);
      const now = new Date();

      await syncJobs.updateOne(
        scoped(userObjectId, { accountId: accountObjectId, kind: "initial" }),
        { $set: { status: "completed", finishedAt: now } }
      );

      await accounts.updateOne(
        scoped(userObjectId, { _id: accountObjectId }),
        { $set: { status: "connected", lastSyncAt: now, updatedAt: now } }
      );
    });

    logger.info("email_sync.initial_completed", { accountId, userId, totalImported: ingestionSummary.imported });
    return { status: "completed", imported: ingestionSummary.imported };
  }
);

export const emailSyncIncremental = inngest.createFunction(
  {
    id: "email-sync-incremental",
    triggers: [{ event: "email/sync.incremental" }],
    concurrency: { limit: 1, key: "event.data.accountId" },
    retries: 2,
  },
  async ({ event, step }) => {
    const { accountId, userId } = event.data as { accountId: string; userId: string };

    const account = await step.run("load-account", async () => {
      const { accounts } = await getCollections();
      const doc = await accounts.findOne(scoped(new ObjectId(userId), { _id: new ObjectId(accountId) }));
      if (!doc || doc.status === "disconnected" || !doc.syncEnabled) return null;
      return {
        id: doc._id.toString(),
        userId: doc.userId.toString(),
      };
    });

    if (!account) {
      return { status: "skipped" };
    }

    const accessToken = await step.run("get-token", async () => {
      const { accounts } = await getCollections();
      const fullDoc = await accounts.findOne({ _id: new ObjectId(accountId) });
      if (!fullDoc) throw new Error("Account vanished");
      return getFreshAccessToken(fullDoc);
    });

    // Fetch the latest messages (top 15) to capture recent inbox arrivals
    const latestMessages = await step.run("fetch-recent", async () => {
      const adapter = new GmailProviderAdapter();
      return adapter.listMessageIds(accessToken, { maxResults: 15 });
    });

    const newEmailIds = await step.run("ingest-recent", async () => {
      return measureAsync("worker.sync_incremental_ingest", async () => {
        const adapter = new GmailProviderAdapter();
        const userObjectId = new ObjectId(userId);
        const accountObjectId = new ObjectId(accountId);
        const { emails } = await getCollections();

        // Pre-filter already synced providerMessageIds to avoid unnecessary Gmail API calls
        const existing =
          latestMessages.messageIds.length > 0
            ? await emails
                .find(
                  scoped(userObjectId, {
                    accountId: accountObjectId,
                    providerMessageId: { $in: latestMessages.messageIds },
                  }),
                  { projection: { providerMessageId: 1 } }
                )
                .toArray()
            : [];
        const existingSet = new Set(existing.map((e) => e.providerMessageId));
        const missingIds = latestMessages.messageIds.filter((id) => !existingSet.has(id));

        if (missingIds.length === 0) return [];

        const settled = await mapWithConcurrency(missingIds, 5, async (messageId) => {
          const rawMessage = await adapter.fetchMessage(accessToken, messageId);
          const normalized = normalizeEmail({
            userId: userObjectId,
            accountId: accountObjectId,
            raw: rawMessage,
          });
          return upsertNormalizedEmail(normalized);
        });

        const inserted: string[] = [];
        for (let i = 0; i < settled.length; i++) {
          const r = settled[i]!;
          if (r.status === "fulfilled") {
            if (r.value.isNew) inserted.push(r.value.emailId.toString());
          } else {
            logger.warn("email_sync.incremental_message_err", {
              messageId: missingIds[i],
              err: r.reason,
            });
          }
        }
        return inserted;
      });
    });

    if (newEmailIds.length > 0) {
      await step.run("queue-analysis", async () => {
        await inngest.send({
          name: "email/analyze.batch",
          data: { userId, emailIds: newEmailIds },
        });
      });
    }

    await step.run("update-sync-timestamp", async () => {
      const { accounts } = await getCollections();
      await accounts.updateOne(
        scoped(new ObjectId(userId), { _id: new ObjectId(accountId) }),
        { $set: { lastSyncAt: new Date(), updatedAt: new Date() } }
      );
    });

    return { status: "completed", newMessages: newEmailIds.length };
  }
);

import { inngest } from "@/workers/client";
import { pingDb } from "@/lib/db/mongodb";
import { logger } from "@/lib/logger";
import { emailSyncInitial, emailSyncIncremental } from "@/workers/email-sync";
import { emailAnalyzeBatch, emailAnalyzeSingle } from "@/workers/analysis";
import { emailEmbedBatch } from "@/workers/embeddings";
import { scheduledReminderCheck, userReminderCheck } from "@/workers/reminders";

/** Phase 1 smoke-test function: proves Inngest -> Vercel function -> MongoDB wiring end to end. */
export const systemPing = inngest.createFunction(
  { id: "system-ping", triggers: [{ event: "system/ping" }] },
  async ({ step }) => {
    const dbOk = await step.run("check-database", () => pingDb());
    logger.info("inngest.system_ping", { dbOk });
    return { dbOk };
  },
);

/** Registered with the Inngest route (/api/inngest). */
export const functions = [
  systemPing,
  emailSyncInitial,
  emailSyncIncremental,
  emailAnalyzeBatch,
  emailAnalyzeSingle,
  emailEmbedBatch,
  scheduledReminderCheck,
  userReminderCheck,
];

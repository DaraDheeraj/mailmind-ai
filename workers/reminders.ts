import { ObjectId } from "mongodb";
import { inngest } from "@/workers/client";
import { dispatchDueReminders } from "@/lib/notifications/service";

/**
 * Hourly scheduled workflow that evaluates confirmed deadlines and pending tasks
 * due within 24 hours or overdue, creating deduplicated notifications.
 */
export const scheduledReminderCheck = inngest.createFunction(
  {
    id: "scheduled-reminder-check",
    triggers: [{ cron: "0 * * * *" }],
    retries: 2,
  },
  async ({ step }) => {
    const summary = await step.run("check-due-deadlines-and-tasks", async () => {
      return dispatchDueReminders();
    });

    return {
      processedReminders: summary.createdNotifications,
      ...summary,
    };
  }
);

/**
 * Event-driven reminder check triggered for a specific user (e.g., when confirming a deadline).
 */
export const userReminderCheck = inngest.createFunction(
  {
    id: "user-reminder-check",
    triggers: [{ event: "notifications/reminders.check" }],
    concurrency: { limit: 2, key: "event.data.userId" },
    retries: 2,
  },
  async ({ event, step }) => {
    const { userId } = event.data as { userId: string };
    const userObjectId = new ObjectId(userId);

    const summary = await step.run("check-user-reminders", async () => {
      return dispatchDueReminders(userObjectId);
    });

    return { success: true, ...summary };
  }
);

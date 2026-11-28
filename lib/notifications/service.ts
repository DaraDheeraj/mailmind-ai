import { ObjectId } from "mongodb";
import crypto from "crypto";
import { getCollections, scoped } from "@/lib/db/collections";
import { logger } from "@/lib/logger";
import { formatDateInTimezone, normalizeTimezone } from "@/lib/utils/timezone";
import type { NotificationDoc } from "@/types/models";

export interface ReminderDispatchSummary {
  checkedDeadlines: number;
  checkedTasks: number;
  createdNotifications: number;
}

function makeReminderKey(kind: string, targetId: string, dueAt: Date): string {
  const hash = crypto
    .createHash("sha256")
    .update(`${kind}_${targetId}_${dueAt.toISOString()}`)
    .digest("hex")
    .slice(0, 16);
  return `notif_${kind}_${hash}`;
}

/**
 * Evaluates upcoming (next 24h) and overdue confirmed deadlines and pending tasks,
 * creating deduplicated persistent notifications formatted in the item's timezone.
 * When `targetUserId` is omitted, evaluates across all users (for cron runs).
 */
export async function dispatchDueReminders(
  targetUserId?: ObjectId,
  now: Date = new Date()
): Promise<ReminderDispatchSummary> {
  const { deadlines, tasks, notifications } = await getCollections();
  const in24Hours = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const deadlineFilter = targetUserId
    ? scoped(targetUserId, { status: "confirmed", reminderEnabled: true, dueAt: { $lte: in24Hours } })
    : { status: "confirmed" as const, reminderEnabled: true, dueAt: { $lte: in24Hours } };

  const taskFilter = targetUserId
    ? scoped(targetUserId, { status: "pending", dueAt: { $ne: null, $lte: in24Hours } })
    : { status: "pending" as const, dueAt: { $ne: null, $lte: in24Hours } };

  const [dueDeadlines, dueTasks] = await Promise.all([
    deadlines.find(deadlineFilter).toArray(),
    tasks.find(taskFilter).toArray(),
  ]);

  let createdNotifications = 0;

  for (const dl of dueDeadlines) {
    const isOverdue = dl.dueAt.getTime() < now.getTime();
    const kind = isOverdue ? "deadline_overdue" : "deadline_upcoming";
    const tz = normalizeTimezone(dl.timezone);
    const formattedTime = formatDateInTimezone(dl.dueAt, tz);
    const dedupeKey = makeReminderKey(kind, dl._id.toString(), dl.dueAt);

    const doc: Omit<NotificationDoc, "_id"> = {
      userId: dl.userId,
      kind,
      title: isOverdue ? `Overdue Deadline: ${dl.title}` : `Deadline Due Soon: ${dl.title}`,
      message: isOverdue
        ? `Deadline "${dl.title}" was due on ${formattedTime}.`
        : `Deadline "${dl.title}" is due on ${formattedTime}.`,
      emailId: dl.emailId,
      taskId: null,
      deadlineId: dl._id,
      dueAt: dl.dueAt,
      timezone: tz,
      read: false,
      dedupeKey,
      createdAt: now,
    };

    const res = await notifications.updateOne(
      scoped(dl.userId, { dedupeKey }),
      { $setOnInsert: doc },
      { upsert: true }
    );

    if (res.upsertedCount > 0) {
      createdNotifications++;
      logger.info("reminder.dispatched", {
        kind,
        deadlineId: dl._id.toString(),
        userId: dl.userId.toString(),
        dueAt: dl.dueAt.toISOString(),
        timezone: tz,
      });
    }
  }

  for (const task of dueTasks) {
    if (!task.dueAt) continue;
    const isOverdue = task.dueAt.getTime() < now.getTime();
    const kind = isOverdue ? "task_overdue" : "task_upcoming";
    const tz = normalizeTimezone(task.timezone);
    const formattedTime = formatDateInTimezone(task.dueAt, tz);
    const dedupeKey = makeReminderKey(kind, task._id.toString(), task.dueAt);

    const doc: Omit<NotificationDoc, "_id"> = {
      userId: task.userId,
      kind,
      title: isOverdue ? `Overdue Task: ${task.title}` : `Task Due Soon: ${task.title}`,
      message: isOverdue
        ? `Task "${task.title}" passed its due date (${formattedTime}).`
        : `Task "${task.title}" is due on ${formattedTime}.`,
      emailId: task.emailId,
      taskId: task._id,
      deadlineId: null,
      dueAt: task.dueAt,
      timezone: tz,
      read: false,
      dedupeKey,
      createdAt: now,
    };

    const res = await notifications.updateOne(
      scoped(task.userId, { dedupeKey }),
      { $setOnInsert: doc },
      { upsert: true }
    );

    if (res.upsertedCount > 0) {
      createdNotifications++;
      logger.info("reminder.dispatched", {
        kind,
        taskId: task._id.toString(),
        userId: task.userId.toString(),
        dueAt: task.dueAt.toISOString(),
        timezone: tz,
      });
    }
  }

  return {
    checkedDeadlines: dueDeadlines.length,
    checkedTasks: dueTasks.length,
    createdNotifications,
  };
}


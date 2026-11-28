import type { Metadata } from "next";
import { ObjectId } from "mongodb";
import { auth } from "@/auth";
import { PageHeader } from "@/components/ui/page-header";
import { getCollections, scoped } from "@/lib/db/collections";
import { isItemOverdue, normalizeTimezone } from "@/lib/utils/timezone";
import {
  TaskManager,
  type TaskItem,
  type DeadlineItem,
  type NotificationItem,
} from "@/components/tasks/task-manager";

export const metadata: Metadata = { title: "Tasks & Deadlines" };
export const dynamic = "force-dynamic";

export default async function TasksPage() {
  const session = await auth();
  const userId = new ObjectId(session!.user.id);

  const { tasks, deadlines, notifications, emails } = await getCollections();
  const now = new Date();

  const [rawTasks, rawDeadlines, rawNotifications] = await Promise.all([
    tasks
      .find(scoped(userId, { status: { $ne: "dismissed" } }))
      .sort({ dueAt: 1, createdAt: -1 })
      .toArray(),
    deadlines
      .find(scoped(userId, { status: { $ne: "dismissed" } }))
      .sort({ dueAt: 1 })
      .toArray(),
    notifications
      .find(scoped(userId))
      .sort({ createdAt: -1 })
      .limit(50)
      .toArray(),
  ]);

  const emailIds = Array.from(
    new Set([
      ...rawTasks.map((t) => t.emailId).filter((id): id is ObjectId => id !== null),
      ...rawDeadlines.map((d) => d.emailId),
    ])
  );

  const emailDocs =
    emailIds.length > 0
      ? await emails
          .find(scoped(userId, { _id: { $in: emailIds } }), { projection: { subject: 1, from: 1 } })
          .toArray()
      : [];

  const emailMap = new Map(emailDocs.map((e) => [e._id.toString(), e]));

  const formattedTasks: TaskItem[] = rawTasks.map((t) => {
    const parentEmail = t.emailId ? emailMap.get(t.emailId.toString()) : null;
    return {
      id: t._id.toString(),
      title: t.title,
      description: t.description,
      dueAt: t.dueAt ? t.dueAt.toISOString() : null,
      timezone: normalizeTimezone(t.timezone),
      priority: t.priority ?? "Medium",
      status: t.status,
      isOverdue: isItemOverdue(t.dueAt, t.status, now),
      confidence: t.confidence,
      sourceEmail: parentEmail
        ? {
            id: t.emailId!.toString(),
            subject: parentEmail.subject,
            from: parentEmail.from.name || parentEmail.from.address,
          }
        : null,
    };
  });

  const formattedDeadlines: DeadlineItem[] = rawDeadlines.map((d) => {
    const parentEmail = emailMap.get(d.emailId.toString());
    return {
      id: d._id.toString(),
      title: d.title,
      dueAt: d.dueAt.toISOString(),
      timezone: normalizeTimezone(d.timezone),
      originalPhrase: d.originalPhrase,
      confidence: d.confidence,
      status: d.status,
      reminderEnabled: d.reminderEnabled,
      isOverdue: isItemOverdue(d.dueAt, d.status, now),
      sourceEmail: parentEmail
        ? {
            id: d.emailId.toString(),
            subject: parentEmail.subject,
            from: parentEmail.from.name || parentEmail.from.address,
          }
        : null,
    };
  });

  const formattedNotifications: NotificationItem[] = rawNotifications.map((n) => ({
    id: n._id.toString(),
    kind: n.kind,
    title: n.title,
    message: n.message,
    emailId: n.emailId ? n.emailId.toString() : null,
    taskId: n.taskId ? n.taskId.toString() : null,
    deadlineId: n.deadlineId ? n.deadlineId.toString() : null,
    dueAt: n.dueAt.toISOString(),
    timezone: normalizeTimezone(n.timezone),
    read: n.read,
    createdAt: n.createdAt.toISOString(),
  }));

  return (
    <>
      <PageHeader
        title="Tasks & Deadlines"
        description="Review AI-extracted action items, track overdue and pending tasks, confirm deadlines, and manage automated reminders."
      />
      <TaskManager
        initialTasks={formattedTasks}
        initialDeadlines={formattedDeadlines}
        initialNotifications={formattedNotifications}
      />
    </>
  );
}

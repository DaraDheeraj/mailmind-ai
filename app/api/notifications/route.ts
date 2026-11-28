import { NextResponse } from "next/server";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { getCollections, scoped } from "@/lib/db/collections";
import { dispatchDueReminders } from "@/lib/notifications/service";

export const dynamic = "force-dynamic";

/**
 * GET /api/notifications
 * Retrieves notifications for the authenticated user sorted newest first.
 */
export const GET = apiHandler(async (req) => {
  const { userId } = await requireUser();
  const url = new URL(req.url);
  const unreadOnly = url.searchParams.get("unreadOnly") === "true";

  const { notifications } = await getCollections();
  const filter = unreadOnly ? scoped(userId, { read: false }) : scoped(userId, {});

  const [docs, unreadCount] = await Promise.all([
    notifications.find(filter).sort({ createdAt: -1 }).limit(50).toArray(),
    notifications.countDocuments(scoped(userId, { read: false })),
  ]);

  return NextResponse.json({
    unreadCount,
    notifications: docs.map((n) => ({
      id: n._id.toString(),
      kind: n.kind,
      title: n.title,
      message: n.message,
      emailId: n.emailId ? n.emailId.toString() : null,
      taskId: n.taskId ? n.taskId.toString() : null,
      deadlineId: n.deadlineId ? n.deadlineId.toString() : null,
      dueAt: n.dueAt.toISOString(),
      timezone: n.timezone,
      read: n.read,
      createdAt: n.createdAt.toISOString(),
    })),
  });
});

/**
 * POST /api/notifications
 * Runs due/overdue reminder evaluation immediately for the authenticated user.
 */
export const POST = apiHandler(async () => {
  const { userId } = await requireUser();
  const summary = await dispatchDueReminders(userId);

  return NextResponse.json({
    success: true,
    ...summary,
  });
});

/**
 * PATCH /api/notifications
 * Marks all unread notifications as read for the authenticated user.
 */
export const PATCH = apiHandler(async () => {
  const { userId } = await requireUser();
  const { notifications } = await getCollections();

  const res = await notifications.updateMany(
    scoped(userId, { read: false }),
    { $set: { read: true } }
  );

  return NextResponse.json({
    success: true,
    modifiedCount: res.modifiedCount,
  });
});


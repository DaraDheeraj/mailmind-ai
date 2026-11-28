import { beforeEach, describe, expect, it, vi } from "vitest";
import { ObjectId } from "mongodb";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";

vi.mock("@/lib/auth/session", () => ({
  requireUser: vi.fn(),
}));

vi.mock("@/lib/db/collections", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db/collections")>();
  return {
    ...actual,
    getCollections: vi.fn(),
    scoped: vi.fn((userId, filter = {}) => ({ ...filter, userId })),
  };
});

import { requireUser } from "@/lib/auth/session";
import { getCollections } from "@/lib/db/collections";
import { unauthorized } from "@/lib/errors";
import {
  formatDateInTimezone,
  isItemOverdue,
  isValidTimezone,
  normalizeTimezone,
} from "@/lib/utils/timezone";
import { dispatchDueReminders } from "@/lib/notifications/service";
import {
  GET as getNotifications,
  POST as triggerNotificationsCheck,
  PATCH as markAllNotificationsRead,
} from "@/app/api/notifications/route";
import {
  PATCH as patchNotification,
  DELETE as deleteNotification,
} from "@/app/api/notifications/[id]/route";
import { TaskManager } from "@/components/tasks/task-manager";

describe("Phase 8 — Timezones, Automated Reminders, Notifications & UI", () => {
  const mockUserId = new ObjectId();
  const mockEmailId = new ObjectId();
  const mockDeadlineId = new ObjectId();
  const mockTaskId = new ObjectId();
  const mockNotifId = new ObjectId();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(requireUser).mockResolvedValue({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });
  });

  it("validates, normalizes, and formats timezones accurately with overdue boundary checks", () => {
    expect(isValidTimezone("Asia/Kolkata")).toBe(true);
    expect(isValidTimezone("America/New_York")).toBe(true);
    expect(isValidTimezone("Invalid/Zone")).toBe(false);

    expect(normalizeTimezone("Asia/Kolkata")).toBe("Asia/Kolkata");
    expect(normalizeTimezone("Mars/Olympus")).toBe("UTC");
    expect(normalizeTimezone(null)).toBe("UTC");

    const sampleDate = new Date("2026-11-27T12:00:00Z");
    const formattedUtc = formatDateInTimezone(sampleDate, "UTC");
    expect(formattedUtc).toContain("Nov 27, 2026");

    const now = new Date("2026-11-27T12:00:00Z");
    expect(isItemOverdue("2026-11-27T11:00:00Z", "pending", now)).toBe(true);
    expect(isItemOverdue("2026-11-27T13:00:00Z", "pending", now)).toBe(false);
    expect(isItemOverdue("2026-11-27T11:00:00Z", "done", now)).toBe(false);
    expect(isItemOverdue("2026-11-27T11:00:00Z", "dismissed", now)).toBe(false);
  });

  it("dispatchDueReminders creates deduplicated notifications for upcoming and overdue deadlines & tasks", async () => {
    const now = new Date("2026-11-27T12:00:00Z");
    const upcomingDue = new Date("2026-11-27T20:00:00Z"); // +8h
    const overdueTaskDate = new Date("2026-11-27T08:00:00Z"); // -4h

    const notificationsUpdateOne = vi
      .fn()
      .mockResolvedValueOnce({ upsertedCount: 1 }) // upcoming deadline created
      .mockResolvedValueOnce({ upsertedCount: 1 }); // overdue task created

    vi.mocked(getCollections).mockResolvedValueOnce({
      deadlines: {
        find: vi.fn().mockReturnValue({
          toArray: vi.fn().mockResolvedValueOnce([
            {
              _id: mockDeadlineId,
              userId: mockUserId,
              emailId: mockEmailId,
              title: "Submit Final Report",
              dueAt: upcomingDue,
              timezone: "America/New_York",
              status: "confirmed",
              reminderEnabled: true,
            },
          ]),
        }),
      } as any,
      tasks: {
        find: vi.fn().mockReturnValue({
          toArray: vi.fn().mockResolvedValueOnce([
            {
              _id: mockTaskId,
              userId: mockUserId,
              emailId: mockEmailId,
              title: "Confirm Flight Itinerary",
              dueAt: overdueTaskDate,
              timezone: "Asia/Kolkata",
              status: "pending",
            },
          ]),
        }),
      } as any,
      notifications: { updateOne: notificationsUpdateOne } as any,
    } as any);

    const summary = await dispatchDueReminders(mockUserId, now);
    expect(summary.checkedDeadlines).toBe(1);
    expect(summary.checkedTasks).toBe(1);
    expect(summary.createdNotifications).toBe(2);

    // Ensure idempotent $setOnInsert + dedupeKey upserts prevent duplicate reminders
    expect(notificationsUpdateOne).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ userId: mockUserId, dedupeKey: expect.stringContaining("notif_deadline_upcoming_") }),
      expect.objectContaining({
        $setOnInsert: expect.objectContaining({
          kind: "deadline_upcoming",
          timezone: "America/New_York",
          read: false,
        }),
      }),
      { upsert: true }
    );

    expect(notificationsUpdateOne).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ userId: mockUserId, dedupeKey: expect.stringContaining("notif_task_overdue_") }),
      expect.objectContaining({
        $setOnInsert: expect.objectContaining({
          kind: "task_overdue",
          timezone: "Asia/Kolkata",
          read: false,
        }),
      }),
      { upsert: true }
    );
  });

  it("Notifications APIs enforce auth, list unread counts, mark read, and delete scoped by user", async () => {
    vi.mocked(requireUser).mockRejectedValueOnce(unauthorized());
    const unauthRes = await (getNotifications as any)(new Request("http://localhost:3000/api/notifications"));
    expect(unauthRes.status).toBe(401);

    // GET /api/notifications
    vi.mocked(getCollections).mockResolvedValueOnce({
      notifications: {
        find: vi.fn().mockReturnValue({
          sort: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              toArray: vi.fn().mockResolvedValueOnce([
                {
                  _id: mockNotifId,
                  userId: mockUserId,
                  kind: "deadline_upcoming",
                  title: "Deadline Due Soon",
                  message: "Due today",
                  emailId: mockEmailId,
                  taskId: null,
                  deadlineId: mockDeadlineId,
                  dueAt: new Date("2026-11-27T18:00:00Z"),
                  timezone: "UTC",
                  read: false,
                  createdAt: new Date("2026-11-27T12:00:00Z"),
                },
              ]),
            }),
          }),
        }),
        countDocuments: vi.fn().mockResolvedValueOnce(1),
      } as any,
    } as any);

    const listRes = await (getNotifications as any)(new Request("http://localhost:3000/api/notifications"));
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.unreadCount).toBe(1);
    expect(listBody.notifications).toHaveLength(1);

    // POST /api/notifications (trigger check)
    vi.mocked(getCollections).mockResolvedValueOnce({
      deadlines: { find: vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValueOnce([]) }) } as any,
      tasks: { find: vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValueOnce([]) }) } as any,
      notifications: { updateOne: vi.fn() } as any,
    } as any);

    const checkRes = await (triggerNotificationsCheck as any)(
      new Request("http://localhost:3000/api/notifications", { method: "POST" })
    );
    expect(checkRes.status).toBe(200);

    // PATCH /api/notifications (mark all read)
    const updateMany = vi.fn().mockResolvedValueOnce({ modifiedCount: 2 });
    vi.mocked(getCollections).mockResolvedValueOnce({
      notifications: { updateMany } as any,
    } as any);

    const markAllRes = await (markAllNotificationsRead as any)(
      new Request("http://localhost:3000/api/notifications", { method: "PATCH" })
    );
    expect(markAllRes.status).toBe(200);
    expect((await markAllRes.json()).modifiedCount).toBe(2);

    // PATCH /api/notifications/[id] (single read update)
    const findOneAndUpdate = vi.fn().mockResolvedValueOnce({ _id: mockNotifId, read: true });
    vi.mocked(getCollections).mockResolvedValueOnce({
      notifications: { findOneAndUpdate } as any,
    } as any);
    const singlePatchRes = await (patchNotification as any)(
      new Request(`http://localhost:3000/api/notifications/${mockNotifId.toString()}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ read: true }),
      }),
      { params: Promise.resolve({ id: mockNotifId.toString() }) }
    );
    expect(singlePatchRes.status).toBe(200);

    // DELETE /api/notifications/[id]
    const deleteOne = vi.fn().mockResolvedValueOnce({ deletedCount: 0 });
    vi.mocked(getCollections).mockResolvedValueOnce({
      notifications: { deleteOne } as any,
    } as any);
    const notFoundDel = await (deleteNotification as any)(
      new Request(`http://localhost:3000/api/notifications/${mockNotifId.toString()}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: mockNotifId.toString() }) }
    );
    expect(notFoundDel.status).toBe(404);
  });

  it("renders TaskManager dashboard with Pending, Overdue, Completed, Priority, Deadlines, and Notifications", () => {
    const html = renderToStaticMarkup(
      React.createElement(TaskManager, {
        initialTasks: [
          {
            id: "t_overdue",
            title: "Submit Signed Offer",
            description: null,
            dueAt: "2026-11-20T17:00:00.000Z",
            timezone: "America/New_York",
            priority: "High",
            status: "pending",
            isOverdue: true,
            confidence: 0.9,
            sourceEmail: {
              id: "email_1",
              subject: "Offer Letter",
              from: "HR Team",
            },
          },
          {
            id: "t_done",
            title: "Reply to Recruiter",
            description: null,
            dueAt: null,
            timezone: "UTC",
            priority: "Low",
            status: "done",
            isOverdue: false,
            confidence: 0.8,
            sourceEmail: null,
          },
        ],
        initialDeadlines: [
          {
            id: "d_1",
            title: "Deadline: Nov 28",
            dueAt: "2026-11-28T17:00:00.000Z",
            timezone: "UTC",
            originalPhrase: "Nov 28",
            confidence: 0.9,
            status: "confirmed",
            reminderEnabled: true,
            isOverdue: false,
            sourceEmail: {
              id: "email_1",
              subject: "Offer Letter",
              from: "HR Team",
            },
          },
        ],
        initialNotifications: [
          {
            id: "n_1",
            kind: "task_overdue",
            title: "Overdue Task: Submit Signed Offer",
            message: "Passed due date.",
            emailId: "email_1",
            taskId: "t_overdue",
            deadlineId: null,
            dueAt: "2026-11-20T17:00:00.000Z",
            timezone: "America/New_York",
            read: false,
            createdAt: "2026-11-26T10:00:00.000Z",
          },
        ],
      })
    );

    expect(html).toContain("Pending Tasks");
    expect(html).toContain("Overdue (1)");
    expect(html).toContain("Completed (1)");
    expect(html).toContain("Unread Reminders");
    expect(html).toContain("Submit Signed Offer");
    expect(html).toContain("High priority");
    expect(html).toContain('/inbox/email_1');
  });
});


import { beforeEach, describe, expect, it, vi } from "vitest";
import { ObjectId } from "mongodb";

vi.mock("@/lib/auth/session", () => ({
  requireUser: vi.fn(),
}));

vi.mock("@/lib/db/collections", () => ({
  getCollections: vi.fn(),
  scoped: vi.fn((userId, filter = {}) => ({ ...filter, userId })),
}));

import { requireUser } from "@/lib/auth/session";
import { getCollections } from "@/lib/db/collections";
import { unauthorized } from "@/lib/errors";
import { GET as getTasks, POST as createTask } from "@/app/api/tasks/route";
import { PATCH as updateTask, DELETE as deleteTask } from "@/app/api/tasks/[id]/route";
import { GET as getDeadlines } from "@/app/api/deadlines/route";
import { PATCH as updateDeadline } from "@/app/api/deadlines/[id]/route";

describe("Phase 8 — Tasks, Deadlines & Notifications API", () => {
  const mockUserId = new ObjectId();
  const mockTaskId = new ObjectId();
  const mockDeadlineId = new ObjectId();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET /api/tasks returns 401 when unauthenticated", async () => {
    vi.mocked(requireUser).mockRejectedValueOnce(unauthorized());
    const req = new Request("http://localhost:3000/api/tasks");
    const res = await (getTasks as any)(req, {});
    expect(res.status).toBe(401);
  });

  it("POST /api/tasks creates a task for the authenticated user", async () => {
    vi.mocked(requireUser).mockResolvedValueOnce({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });

    const insertOne = vi.fn().mockResolvedValueOnce({ insertedId: mockTaskId });
    vi.mocked(getCollections).mockResolvedValueOnce({
      tasks: { insertOne } as any,
    } as any);

    const req = new Request("http://localhost:3000/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Submit reimbursement form",
        description: "Submit hotel and travel receipt",
      }),
    });

    const res = await (createTask as any)(req, {});
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.task.title).toBe("Submit reimbursement form");
    expect(body.task.status).toBe("pending");
  });

  it("PATCH /api/tasks/[id] updates task status to done", async () => {
    vi.mocked(requireUser).mockResolvedValueOnce({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });

    const findOneAndUpdate = vi.fn().mockResolvedValueOnce({
      _id: mockTaskId,
      title: "Submit reimbursement form",
      status: "done",
      dueAt: null,
      updatedAt: new Date(),
    });

    vi.mocked(getCollections).mockResolvedValueOnce({
      tasks: { findOneAndUpdate } as any,
    } as any);

    const req = new Request(`http://localhost:3000/api/tasks/${mockTaskId.toString()}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "done" }),
    });

    const res = await (updateTask as any)(req, {
      params: Promise.resolve({ id: mockTaskId.toString() }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.task.status).toBe("done");
  });

  it("DELETE /api/tasks/[id] removes the task", async () => {
    vi.mocked(requireUser).mockResolvedValueOnce({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });

    const deleteOne = vi.fn().mockResolvedValueOnce({ deletedCount: 1 });
    vi.mocked(getCollections).mockResolvedValueOnce({
      tasks: { deleteOne } as any,
    } as any);

    const req = new Request(`http://localhost:3000/api/tasks/${mockTaskId.toString()}`, { method: "DELETE" });
    const res = await (deleteTask as any)(req, {
      params: Promise.resolve({ id: mockTaskId.toString() }),
    });

    expect(res.status).toBe(200);
    expect(deleteOne).toHaveBeenCalled();
  });

  it("PATCH /api/deadlines/[id] confirms candidate deadline with reminders enabled", async () => {
    vi.mocked(requireUser).mockResolvedValueOnce({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });

    const findOneAndUpdate = vi.fn().mockResolvedValueOnce({
      _id: mockDeadlineId,
      title: "Project Milestone Due",
      dueAt: new Date("2026-11-20T17:00:00Z"),
      status: "confirmed",
      reminderEnabled: true,
    });

    vi.mocked(getCollections).mockResolvedValueOnce({
      deadlines: { findOneAndUpdate } as any,
    } as any);

    const req = new Request(`http://localhost:3000/api/deadlines/${mockDeadlineId.toString()}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "confirmed", reminderEnabled: true }),
    });

    const res = await (updateDeadline as any)(req, {
      params: Promise.resolve({ id: mockDeadlineId.toString() }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.deadline.status).toBe("confirmed");
    expect(body.deadline.reminderEnabled).toBe(true);
  });

  it("GET /api/tasks filters by priority and overdue status and enriches source emails", async () => {
    vi.mocked(requireUser).mockResolvedValueOnce({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });

    const sourceEmailId = new ObjectId();
    const pastDate = new Date(Date.now() - 2 * 60 * 60 * 1000);

    const tasksFind = vi.fn().mockReturnValue({
      sort: vi.fn().mockReturnValue({
        toArray: vi.fn().mockResolvedValueOnce([
          {
            _id: mockTaskId,
            userId: mockUserId,
            emailId: sourceEmailId,
            title: "Submit Tax Document",
            description: "Attach W-2",
            dueAt: pastDate,
            timezone: "America/New_York",
            priority: "High",
            status: "pending",
            confidence: 0.9,
            evidence: null,
            createdAt: new Date(),
          },
        ]),
      }),
    });

    const emailsFind = vi.fn().mockReturnValue({
      toArray: vi.fn().mockResolvedValueOnce([
        {
          _id: sourceEmailId,
          subject: "Tax Filing Reminder",
          from: { name: "CPA", address: "cpa@firm.com" },
        },
      ]),
    });

    vi.mocked(getCollections).mockResolvedValueOnce({
      tasks: { find: tasksFind } as any,
      emails: { find: emailsFind } as any,
    } as any);

    const req = new Request("http://localhost:3000/api/tasks?priority=High&overdue=true");
    const res = await (getTasks as any)(req, {});
    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.tasks).toHaveLength(1);
    expect(data.tasks[0].priority).toBe("High");
    expect(data.tasks[0].isOverdue).toBe(true);
    expect(data.tasks[0].timezone).toBe("America/New_York");
    expect(data.tasks[0].sourceEmail.id).toBe(sourceEmailId.toString());

    const filterArg = tasksFind.mock.calls[0]?.[0];
    expect(filterArg.priority).toBe("High");
    expect(filterArg.userId).toEqual(mockUserId);
  });

  it("POST /api/tasks validates and normalizes timezone and priority", async () => {
    vi.mocked(requireUser).mockResolvedValueOnce({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });

    const insertOne = vi.fn().mockResolvedValueOnce({ insertedId: mockTaskId });
    vi.mocked(getCollections).mockResolvedValueOnce({
      tasks: { insertOne } as any,
    } as any);

    const req = new Request("http://localhost:3000/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Prepare slide deck",
        priority: "High",
        timezone: "Asia/Kolkata",
        dueAt: "2026-12-01T10:00:00Z",
      }),
    });

    const res = await (createTask as any)(req, {});
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.task.priority).toBe("High");
    expect(body.task.timezone).toBe("Asia/Kolkata");
  });

  it("GET /api/deadlines formats due dates in item timezone and flags overdue items", async () => {
    vi.mocked(requireUser).mockResolvedValueOnce({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });

    const sourceEmailId = new ObjectId();
    const pastDue = new Date("2026-11-20T17:00:00Z");

    vi.mocked(getCollections).mockResolvedValueOnce({
      deadlines: {
        find: vi.fn().mockReturnValue({
          sort: vi.fn().mockReturnValue({
            toArray: vi.fn().mockResolvedValueOnce([
              {
                _id: mockDeadlineId,
                userId: mockUserId,
                emailId: sourceEmailId,
                title: "Application Cutoff",
                dueAt: pastDue,
                timezone: "America/Los_Angeles",
                originalPhrase: "Nov 20",
                confidence: 0.9,
                status: "confirmed",
                reminderEnabled: true,
              },
            ]),
          }),
        }),
      } as any,
      emails: {
        find: vi.fn().mockReturnValue({
          toArray: vi.fn().mockResolvedValueOnce([
            {
              _id: sourceEmailId,
              subject: "Grant Deadline",
              from: { name: "Board", address: "grants@org.org" },
            },
          ]),
        }),
      } as any,
    } as any);

    const res = await (getDeadlines as any)(new Request("http://localhost:3000/api/deadlines"), {});
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.deadlines).toHaveLength(1);
    expect(data.deadlines[0].isOverdue).toBe(true);
    expect(data.deadlines[0].timezone).toBe("America/Los_Angeles");
    expect(data.deadlines[0].formattedDueAt).toBeDefined();
  });
});


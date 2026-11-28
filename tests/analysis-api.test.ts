import { beforeEach, describe, expect, it, vi } from "vitest";
import { ObjectId } from "mongodb";

vi.mock("@/lib/auth/session", () => ({
  requireUser: vi.fn(),
}));

vi.mock("@/lib/db/collections", () => ({
  getCollections: vi.fn(),
  scoped: vi.fn((userId, filter = {}) => ({ ...filter, userId })),
}));

vi.mock("@/workers/client", () => ({
  inngest: {
    send: vi.fn().mockResolvedValue({ ids: ["test-event-id"] }),
    createFunction: vi.fn((config, handler) => ({ config, handler })),
  },
}));

import { requireUser } from "@/lib/auth/session";
import { getCollections } from "@/lib/db/collections";
import { inngest } from "@/workers/client";
import { unauthorized } from "@/lib/errors";
import { GET as getAnalysis, POST as rerunAnalysis } from "@/app/api/analysis/[id]/route";
import { POST as batchAnalysis } from "@/app/api/analysis/batch/route";
import { GET as getAnalysisStatus } from "@/app/api/analysis/status/route";
import { runEmailAnalysis } from "@/lib/analysis/service";

describe("Phase 5 — AI Email Analysis Pipeline API", () => {
  const mockUserId = new ObjectId();
  const mockEmailId = new ObjectId();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(requireUser).mockResolvedValue({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });
    vi.mocked(inngest.send).mockResolvedValue({ ids: ["test-event-id"] } as any);
  });

  describe("POST /api/analysis/[id]", () => {
    it("returns 401 when unauthenticated", async () => {
      vi.mocked(requireUser).mockRejectedValueOnce(unauthorized());
      const req = new Request(`http://localhost:3000/api/analysis/${mockEmailId.toString()}`, { method: "POST" });
      const res = await (rerunAnalysis as any)(req, {
        params: Promise.resolve({ id: mockEmailId.toString() }),
      });
      expect(res.status).toBe(401);
    });

    it("returns 400 when ID is invalid", async () => {
      const req = new Request("http://localhost:3000/api/analysis/not-an-id", { method: "POST" });
      const res = await (rerunAnalysis as any)(req, {
        params: Promise.resolve({ id: "not-an-id" }),
      });
      expect(res.status).toBe(400);
    });

    it("returns 404 when email does not exist", async () => {
      vi.mocked(getCollections).mockResolvedValueOnce({
        emails: { findOne: vi.fn().mockResolvedValueOnce(null) } as any,
      } as any);

      const req = new Request(`http://localhost:3000/api/analysis/${mockEmailId.toString()}`, { method: "POST" });
      const res = await (rerunAnalysis as any)(req, {
        params: Promise.resolve({ id: mockEmailId.toString() }),
      });
      expect(res.status).toBe(404);
    });

    it("reruns analysis, updates persistent collections, and returns intelligence", async () => {
      const mockEmailDoc = {
        _id: mockEmailId,
        userId: mockUserId,
        from: { name: "Billing", address: "billing@vendor.com" },
        subject: "Invoice #901 Due Tomorrow",
        bodyText: "Please pay the invoice of $1,200 by tomorrow.",
        sentAt: new Date("2026-11-04T10:00:00Z"),
      };

      const emailsFindOne = vi.fn().mockResolvedValueOnce(mockEmailDoc);
      const analysisUpdateOne = vi.fn().mockResolvedValueOnce({ acknowledged: true });
      const tasksUpdateOne = vi.fn().mockResolvedValue({ acknowledged: true, upsertedCount: 1 });
      const deadlinesUpdateOne = vi.fn().mockResolvedValue({ acknowledged: true, upsertedCount: 1 });

      vi.mocked(getCollections).mockResolvedValueOnce({
        emails: { findOne: emailsFindOne } as any,
        analysis: { updateOne: analysisUpdateOne } as any,
        tasks: { updateOne: tasksUpdateOne } as any,
        deadlines: { updateOne: deadlinesUpdateOne } as any,
      } as any);

      const req = new Request(`http://localhost:3000/api/analysis/${mockEmailId.toString()}`, { method: "POST" });
      const res = await (rerunAnalysis as any)(req, {
        params: Promise.resolve({ id: mockEmailId.toString() }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.analysis.category).toBe("Finance");
      expect(body.analysis.priority).toMatch(/^(High|Medium)$/);
      expect(analysisUpdateOne).toHaveBeenCalled();
    });
  });

  describe("GET /api/analysis/[id]", () => {
    it("returns 401 when unauthenticated", async () => {
      vi.mocked(requireUser).mockRejectedValueOnce(unauthorized());
      const req = new Request(`http://localhost:3000/api/analysis/${mockEmailId.toString()}`);
      const res = await (getAnalysis as any)(req, {
        params: Promise.resolve({ id: mockEmailId.toString() }),
      });
      expect(res.status).toBe(401);
    });

    it("returns 400 for malformed ID", async () => {
      const req = new Request("http://localhost:3000/api/analysis/invalid-hex");
      const res = await (getAnalysis as any)(req, {
        params: Promise.resolve({ id: "invalid-hex" }),
      });
      expect(res.status).toBe(400);
    });

    it("returns 200 with analysis, tasks, and deadlines when found", async () => {
      const mockAnalysisDoc = {
        _id: new ObjectId(),
        userId: mockUserId,
        emailId: mockEmailId,
        status: "complete",
        category: "Finance",
        importanceScore: 80,
        priority: "High",
        summary: "Invoice due soon.",
        sentiment: "neutral",
        replyRequired: "yes",
        spamProbability: 0.05,
        entities: [],
      };

      const mockTask = {
        _id: new ObjectId(),
        userId: mockUserId,
        emailId: mockEmailId,
        title: "Pay invoice",
        description: "Please pay",
        dueAt: new Date(),
        status: "suggested",
        confidence: 0.9,
      };

      const mockDeadline = {
        _id: new ObjectId(),
        userId: mockUserId,
        emailId: mockEmailId,
        title: "Due tomorrow",
        dueAt: new Date(),
        originalPhrase: "tomorrow",
        confidence: 0.85,
        status: "candidate",
        reminderEnabled: false,
      };

      vi.mocked(getCollections).mockResolvedValueOnce({
        emails: { findOne: vi.fn().mockResolvedValueOnce({ _id: mockEmailId }) } as any,
        analysis: { findOne: vi.fn().mockResolvedValueOnce(mockAnalysisDoc) } as any,
        tasks: { find: vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValueOnce([mockTask]) }) } as any,
        deadlines: { find: vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValueOnce([mockDeadline]) }) } as any,
      } as any);

      const req = new Request(`http://localhost:3000/api/analysis/${mockEmailId.toString()}`);
      const res = await (getAnalysis as any)(req, {
        params: Promise.resolve({ id: mockEmailId.toString() }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.analysis.category).toBe("Finance");
      expect(data.tasks.length).toBe(1);
      expect(data.deadlines.length).toBe(1);
    });
  });

  describe("POST /api/analysis/batch", () => {
    it("returns 401 when unauthenticated", async () => {
      vi.mocked(requireUser).mockRejectedValueOnce(unauthorized());
      const req = new Request("http://localhost:3000/api/analysis/batch", {
        method: "POST",
        body: JSON.stringify({ emailIds: [mockEmailId.toString()] }),
      });
      const res = await (batchAnalysis as any)(req);
      expect(res.status).toBe(401);
    });

    it("rejects invalid batch body schema with 400", async () => {
      const req = new Request("http://localhost:3000/api/analysis/batch", {
        method: "POST",
        body: JSON.stringify({ emailIds: [] }),
      });
      const res = await (batchAnalysis as any)(req);
      expect(res.status).toBe(400);
    });

    it("verifies user email ownership and triggers inngest event", async () => {
      const email1 = new ObjectId();
      const email2 = new ObjectId();

      vi.mocked(getCollections).mockResolvedValueOnce({
        emails: {
          find: vi.fn().mockReturnValue({
            toArray: vi.fn().mockResolvedValueOnce([{ _id: email1 }, { _id: email2 }]),
          }),
        } as any,
        analysis: {
          updateOne: vi.fn().mockResolvedValue({ acknowledged: true }),
        } as any,
      } as any);

      const req = new Request("http://localhost:3000/api/analysis/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emailIds: [email1.toString(), email2.toString()] }),
      });

      const res = await (batchAnalysis as any)(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.queued).toBe(true);
      expect(data.count).toBe(2);
      expect(inngest.send).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "email/analyze.batch",
          data: expect.objectContaining({ emailIds: [email1.toString(), email2.toString()] }),
        })
      );
    });
  });

  describe("GET /api/analysis/status", () => {
    it("returns 401 when unauthenticated", async () => {
      vi.mocked(requireUser).mockRejectedValueOnce(unauthorized());
      const req = new Request("http://localhost:3000/api/analysis/status");
      const res = await (getAnalysisStatus as any)(req);
      expect(res.status).toBe(401);
    });

    it("computes user-level status aggregates correctly", async () => {
      const mockAnalysisList = [
        { status: "complete", category: "Finance", priority: "High" },
        { status: "complete", category: "Jobs & Career", priority: "Medium" },
        { status: "failed" },
        { status: "pending" },
      ];

      vi.mocked(getCollections).mockResolvedValueOnce({
        emails: {
          countDocuments: vi.fn().mockImplementation((filter: any) => {
            if (filter["analysis.priority"]) return Promise.resolve(1);
            return Promise.resolve(10);
          }),
        } as any,
        analysis: {
          find: vi.fn().mockReturnValue({
            toArray: vi.fn().mockResolvedValueOnce(mockAnalysisList),
          }),
        } as any,
      } as any);

      const req = new Request("http://localhost:3000/api/analysis/status");
      const res = await (getAnalysisStatus as any)(req);
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.stats.totalEmails).toBe(10);
      expect(data.stats.analyzedEmails).toBe(2);
      expect(data.stats.pendingEmails).toBe(1);
      expect(data.stats.failedEmails).toBe(1);
      expect(data.stats.categoryDistribution.Finance).toBe(1);
      expect(data.stats.categoryDistribution["Jobs & Career"]).toBe(1);
      expect(data.stats.priorityDistribution.High).toBe(1);
    });
  });

  describe("Service Error Handling", () => {
    it("marks analysis document as failed if processing throws", async () => {
      const emailId = new ObjectId();
      const mockEmail = {
        _id: emailId,
        userId: mockUserId,
        from: { name: "Sender", address: "sender@example.com" },
        subject: "Test Crash",
        bodyText: "Sample text",
        sentAt: new Date(),
      };

      const analysisUpdateOne = vi.fn().mockResolvedValue({ acknowledged: true });

      vi.mocked(getCollections).mockResolvedValueOnce({
        emails: { findOne: vi.fn().mockResolvedValueOnce(mockEmail) } as any,
        analysis: {
          updateOne: vi.fn().mockImplementation((filter: any, update: any, options: any) => {
            if (update.$set.status === "failed") {
              return analysisUpdateOne(filter, update, options);
            } else {
              throw new Error("Simulated NLP crash");
            }
          }),
        } as any,
      } as any);

      await expect(runEmailAnalysis(mockUserId, emailId)).rejects.toThrow("Simulated NLP crash");
      expect(analysisUpdateOne).toHaveBeenCalledWith(
        { emailId },
        expect.objectContaining({
          $set: expect.objectContaining({ status: "failed", error: "Simulated NLP crash" }),
        }),
        { upsert: true }
      );
    });
  });
});

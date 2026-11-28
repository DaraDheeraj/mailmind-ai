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
    send: vi.fn().mockResolvedValue({ ids: ["event-123"] }),
  },
}));

import { requireUser } from "@/lib/auth/session";
import { getCollections } from "@/lib/db/collections";
import { inngest } from "@/workers/client";
import { unauthorized } from "@/lib/errors";
import { GET as getEmails } from "@/app/api/emails/route";
import { GET as getEmailById, PATCH as patchEmailById } from "@/app/api/emails/[id]/route";
import { POST as triggerSync } from "@/app/api/accounts/[id]/sync/route";

describe("Phase 3 — Emails & Sync API", () => {
  const mockUserId = new ObjectId();
  const mockAccountId = new ObjectId();
  const mockEmailId = new ObjectId();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET /api/emails returns 401 when user is not authenticated", async () => {
    vi.mocked(requireUser).mockRejectedValueOnce(unauthorized());
    const req = new Request("http://localhost:3000/api/emails");
    const res = await (getEmails as any)(req, {});
    expect(res.status).toBe(401);
  });

  it("GET /api/emails returns paginated email list with analysis", async () => {
    vi.mocked(requireUser).mockResolvedValueOnce({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });

    const mockEmailDoc = {
      _id: mockEmailId,
      userId: mockUserId,
      accountId: mockAccountId,
      providerMessageId: "msg_123",
      threadId: "thr_456",
      from: { name: "Sender", address: "sender@example.com" },
      to: ["user@example.com"],
      subject: "Test Subject",
      bodyText: "This is a test email message content.",
      hasHtml: false,
      hasAttachments: false,
      isRead: true,
      labels: ["INBOX"],
      sentAt: new Date("2026-11-07T10:00:00Z"),
    };

    const mockAnalysisDoc = {
      _id: new ObjectId(),
      userId: mockUserId,
      emailId: mockEmailId,
      category: "Jobs & Career",
      priority: "High",
      importanceScore: 88,
      summary: "Interview request.",
      sentiment: "positive",
      replyRequired: "yes",
    };

    const emailToArray = vi.fn().mockResolvedValueOnce([mockEmailDoc]);
    const emailLimit = vi.fn().mockReturnValue({ toArray: emailToArray });
    const emailSort = vi.fn().mockReturnValue({ limit: emailLimit });
    const emailFind = vi.fn().mockReturnValue({ sort: emailSort });

    const analysisToArray = vi.fn().mockResolvedValueOnce([mockAnalysisDoc]);
    const analysisFind = vi.fn().mockReturnValue({ toArray: analysisToArray });

    vi.mocked(getCollections).mockResolvedValueOnce({
      emails: { find: emailFind } as any,
      analysis: { find: analysisFind } as any,
    } as any);

    const req = new Request("http://localhost:3000/api/emails?limit=10");
    const res = await (getEmails as any)(req, {});
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.emails).toHaveLength(1);
    expect(body.emails[0]).toMatchObject({
      id: mockEmailId.toString(),
      subject: "Test Subject",
      analysis: {
        category: "Jobs & Career",
        priority: "High",
        importanceScore: 88,
      },
    });
    expect(body.pagination.hasMore).toBe(false);
  });

  it("GET /api/emails/[id] retrieves full email and attached entities", async () => {
    vi.mocked(requireUser).mockResolvedValueOnce({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });

    const mockEmailDoc = {
      _id: mockEmailId,
      userId: mockUserId,
      accountId: mockAccountId,
      providerMessageId: "msg_123",
      threadId: "thr_456",
      from: { name: "Sender", address: "sender@example.com" },
      to: ["user@example.com"],
      cc: [],
      subject: "Test Subject",
      bodyText: "Full body text content.",
      hasHtml: false,
      hasAttachments: false,
      isRead: false,
      labels: ["INBOX", "UNREAD"],
      sentAt: new Date("2026-11-07T10:00:00Z"),
      importedAt: new Date("2026-11-07T10:05:00Z"),
    };

    const emailFindOne = vi.fn().mockResolvedValueOnce(mockEmailDoc);
    const analysisFindOne = vi.fn().mockResolvedValueOnce(null);
    const tasksToArray = vi.fn().mockResolvedValueOnce([]);
    const tasksFind = vi.fn().mockReturnValue({ toArray: tasksToArray });
    const deadlinesToArray = vi.fn().mockResolvedValueOnce([]);
    const deadlinesFind = vi.fn().mockReturnValue({ toArray: deadlinesToArray });

    vi.mocked(getCollections).mockResolvedValueOnce({
      emails: { findOne: emailFindOne } as any,
      analysis: { findOne: analysisFindOne } as any,
      tasks: { find: tasksFind } as any,
      deadlines: { find: deadlinesFind } as any,
    } as any);

    const req = new Request(`http://localhost:3000/api/emails/${mockEmailId.toString()}`);
    const res = await (getEmailById as any)(req, {
      params: Promise.resolve({ id: mockEmailId.toString() }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.email.id).toBe(mockEmailId.toString());
    expect(body.email.bodyText).toBe("Full body text content.");
  });

  it("POST /api/accounts/[id]/sync dispatches Inngest synchronization job", async () => {
    vi.mocked(requireUser).mockResolvedValueOnce({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });

    const mockAccountDoc = {
      _id: mockAccountId,
      userId: mockUserId,
      status: "connected",
      lastSyncAt: new Date(),
    };

    const accountFindOne = vi.fn().mockResolvedValueOnce(mockAccountDoc);
    vi.mocked(getCollections).mockResolvedValueOnce({
      accounts: { findOne: accountFindOne } as any,
    } as any);

    const req = new Request(`http://localhost:3000/api/accounts/${mockAccountId.toString()}/sync`, { method: "POST" });
    const res = await (triggerSync as any)(req, {
      params: Promise.resolve({ id: mockAccountId.toString() }),
    });

    expect(res.status).toBe(200);
    expect(inngest.send).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "email/sync.incremental",
        data: expect.objectContaining({ accountId: mockAccountId.toString() }),
      })
    );
  });

  it("GET /api/emails supports search query (q), unreadOnly, category/priority filters, and date_asc sorting", async () => {
    vi.mocked(requireUser).mockResolvedValueOnce({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });

    const matchedEmailId = new ObjectId();
    const analysisLimit = vi.fn().mockReturnValue({
      toArray: vi.fn().mockResolvedValueOnce([{ emailId: matchedEmailId }]),
    });
    const analysisFind = vi.fn()
      .mockReturnValueOnce({ limit: analysisLimit }) // pre-filter query
      .mockReturnValueOnce({
        toArray: vi.fn().mockResolvedValueOnce([
          {
            emailId: matchedEmailId,
            status: "complete",
            category: "Finance",
            categoryConfidence: 0.92,
            priority: "High",
            importanceScore: 85,
            summary: "Invoice due",
            sentiment: "neutral",
            replyRequired: "yes",
            spamProbability: 0.05,
          },
        ]),
      });

    const emailToArray = vi.fn().mockResolvedValueOnce([
      {
        _id: matchedEmailId,
        userId: mockUserId,
        accountId: mockAccountId,
        providerMessageId: "msg_fin",
        threadId: null,
        from: { name: "Acme Billing", address: "billing@acme.com" },
        to: ["user@example.com"],
        subject: "Invoice #555",
        bodyText: "Please pay $500",
        hasHtml: false,
        hasAttachments: false,
        isRead: false,
        labels: ["INBOX", "UNREAD"],
        sentAt: new Date("2026-11-05T10:00:00Z"),
      },
    ]);
    const emailLimit = vi.fn().mockReturnValue({ toArray: emailToArray });
    const emailSort = vi.fn().mockReturnValue({ limit: emailLimit });
    const emailFind = vi.fn().mockReturnValue({ sort: emailSort });

    vi.mocked(getCollections).mockResolvedValueOnce({
      emails: { find: emailFind } as any,
      analysis: { find: analysisFind } as any,
    } as any);

    const req = new Request(
      "http://localhost:3000/api/emails?category=Finance&priority=High&unreadOnly=true&q=Invoice&sort=date_asc"
    );
    const res = await (getEmails as any)(req, {});
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.emails).toHaveLength(1);
    expect(body.emails[0].analysis.category).toBe("Finance");
    expect(emailSort).toHaveBeenCalledWith({ sentAt: 1 });

    // Confirm tenant scoping + search filter were applied
    const filterArg = emailFind.mock.calls[0]?.[0];
    expect(filterArg.userId).toEqual(mockUserId);
    expect(filterArg.isRead).toBe(false);
    expect(filterArg.$or).toBeDefined();
  });

  it("GET /api/emails sorts by importanceScore descending and paginates with offset cursor", async () => {
    vi.mocked(requireUser).mockResolvedValueOnce({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });

    const lowId = new ObjectId();
    const highId = new ObjectId();

    const emailToArray = vi.fn().mockResolvedValueOnce([
      {
        _id: lowId,
        userId: mockUserId,
        accountId: mockAccountId,
        providerMessageId: "m1",
        threadId: null,
        from: { name: "Promo", address: "promo@shop.com" },
        to: ["user@example.com"],
        subject: "Sale 20% off",
        bodyText: "Shop now",
        hasHtml: false,
        hasAttachments: false,
        isRead: true,
        labels: ["INBOX"],
        sentAt: new Date("2026-11-08T10:00:00Z"),
      },
      {
        _id: highId,
        userId: mockUserId,
        accountId: mockAccountId,
        providerMessageId: "m2",
        threadId: null,
        from: { name: "HR", address: "hr@corp.com" },
        to: ["user@example.com"],
        subject: "Urgent Offer Confirmation",
        bodyText: "Please confirm",
        hasHtml: false,
        hasAttachments: false,
        isRead: false,
        labels: ["INBOX"],
        sentAt: new Date("2026-11-07T10:00:00Z"),
      },
    ]);

    const emailFind = vi.fn().mockReturnValue({
      sort: vi.fn().mockReturnValue({
        limit: vi.fn().mockReturnValue({ toArray: emailToArray }),
      }),
    });

    const analysisFind = vi.fn().mockReturnValue({
      toArray: vi.fn().mockResolvedValueOnce([
        { emailId: lowId, status: "complete", category: "Promotions", priority: "Low", importanceScore: 15 },
        { emailId: highId, status: "complete", category: "Important", priority: "High", importanceScore: 92 },
      ]),
    });

    vi.mocked(getCollections).mockResolvedValueOnce({
      emails: { find: emailFind } as any,
      analysis: { find: analysisFind } as any,
    } as any);

    const req = new Request("http://localhost:3000/api/emails?sort=importance_desc&limit=1");
    const res = await (getEmails as any)(req, {});
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.emails).toHaveLength(1);
    expect(body.emails[0].id).toBe(highId.toString());
    expect(body.pagination.hasMore).toBe(true);
    expect(body.pagination.nextCursor).toBe("1");
  });

  it("PATCH /api/emails/[id] enforces auth, validation, scoping, and updates isRead state", async () => {
    // 1. Unauthenticated
    vi.mocked(requireUser).mockRejectedValueOnce(unauthorized());
    const unauthReq = new Request(`http://localhost:3000/api/emails/${mockEmailId.toString()}`, {
      method: "PATCH",
      body: JSON.stringify({ isRead: true }),
    });
    const unauthRes = await (patchEmailById as any)(unauthReq, {
      params: Promise.resolve({ id: mockEmailId.toString() }),
    });
    expect(unauthRes.status).toBe(401);

    // 2. Invalid ID
    vi.mocked(requireUser).mockResolvedValueOnce({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });
    const badReq = new Request("http://localhost:3000/api/emails/invalid-id", {
      method: "PATCH",
      body: JSON.stringify({ isRead: true }),
    });
    const badRes = await (patchEmailById as any)(badReq, {
      params: Promise.resolve({ id: "invalid-id" }),
    });
    expect(badRes.status).toBe(400);

    // 3. Valid update
    vi.mocked(requireUser).mockResolvedValueOnce({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });
    const updateOne = vi.fn().mockResolvedValueOnce({ matchedCount: 1, modifiedCount: 1 });
    vi.mocked(getCollections).mockResolvedValueOnce({
      emails: { updateOne } as any,
    } as any);

    const okReq = new Request(`http://localhost:3000/api/emails/${mockEmailId.toString()}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isRead: true }),
    });
    const okRes = await (patchEmailById as any)(okReq, {
      params: Promise.resolve({ id: mockEmailId.toString() }),
    });
    expect(okRes.status).toBe(200);
    const okData = await okRes.json();
    expect(okData.success).toBe(true);
    expect(okData.email.isRead).toBe(true);
    expect(updateOne).toHaveBeenCalledWith(
      { _id: mockEmailId, userId: mockUserId },
      expect.objectContaining({ $set: expect.objectContaining({ isRead: true }) })
    );
  });
});

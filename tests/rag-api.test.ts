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
import { generateEmbedding } from "@/lib/rag/embeddings";
import { indexEmailsForUser } from "@/lib/rag/indexer";
import { retrieveRelevantChunks } from "@/lib/rag/retrieval";
import { POST as searchPost } from "@/app/api/search/route";
import { POST as reindexPost } from "@/app/api/search/reindex/route";
import { POST as chatPost } from "@/app/api/chat/route";
import { GET as chatHistoryGet } from "@/app/api/chat/history/route";
import { SearchView } from "@/components/search/search-view";
import { RagAssistant } from "@/components/chat/rag-assistant";

describe("Phase 7 — Retrieval, Indexing, APIs, Security & UI", () => {
  const mockUserId = new ObjectId();
  const mockAccountId = new ObjectId();
  const mockEmailId = new ObjectId();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(requireUser).mockResolvedValue({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });
  });

  it("indexEmailsForUser upserts chunks idempotently and removes stale higher-index chunks", async () => {
    const mockEmail = {
      _id: mockEmailId,
      userId: mockUserId,
      accountId: mockAccountId,
      threadId: null,
      subject: "Backend Internship Offer",
      bodyText: "Congratulations on your Software Engineering Internship offer!",
      sentAt: new Date("2026-11-15T10:00:00Z"),
    };

    const chunksUpdateOne = vi.fn().mockResolvedValue({ acknowledged: true });
    const chunksDeleteMany = vi.fn().mockResolvedValue({ deletedCount: 2 });

    vi.mocked(getCollections).mockResolvedValueOnce({
      emails: { findOne: vi.fn().mockResolvedValueOnce(mockEmail) } as any,
      analysis: { findOne: vi.fn().mockResolvedValueOnce({ category: "Jobs & Career" }) } as any,
      chunks: { updateOne: chunksUpdateOne, deleteMany: chunksDeleteMany } as any,
    } as any);

    const res = await indexEmailsForUser(mockUserId, [mockEmailId]);
    expect(res.indexedEmails).toBe(1);
    expect(res.totalChunks).toBe(1);
    expect(res.failedEmails).toBe(0);

    expect(chunksUpdateOne).toHaveBeenCalledWith(
      { emailId: mockEmailId, chunkIndex: 0, userId: mockUserId },
      expect.objectContaining({
        $set: expect.objectContaining({
          category: "Jobs & Career",
          embeddingModel: "all-MiniLM-L6-v2",
        }),
      }),
      { upsert: true }
    );
    expect(chunksDeleteMany).toHaveBeenCalledWith({
      emailId: mockEmailId,
      chunkIndex: { $gte: 1 },
      userId: mockUserId,
    });
  });

  it("retrieveRelevantChunks enforces userId isolation, falls back cleanly from Atlas, and deduplicates by emailId", async () => {
    const chunk1Id = new ObjectId();
    const chunk2Id = new ObjectId();
    const emailA = new ObjectId();

    const textA1 = "Your Google technical interview is scheduled for November 18.";
    const textA2 = "Please join the Google interview link 5 minutes early.";

    const chunksFind = vi.fn().mockReturnValue({
      limit: vi.fn().mockReturnValue({
        toArray: vi.fn().mockResolvedValueOnce([
          {
            _id: chunk1Id,
            emailId: emailA,
            accountId: mockAccountId,
            text: textA1,
            embedding: generateEmbedding(textA1),
            category: "Jobs & Career",
            sentAt: new Date("2026-11-10T10:00:00Z"),
          },
          {
            _id: chunk2Id,
            emailId: emailA,
            accountId: mockAccountId,
            text: textA2,
            embedding: generateEmbedding(textA2),
            category: "Jobs & Career",
            sentAt: new Date("2026-11-10T10:00:00Z"),
          },
        ]),
      }),
    });

    const emailsFind = vi.fn().mockReturnValue({
      toArray: vi.fn().mockResolvedValueOnce([
        {
          _id: emailA,
          subject: "Google Interview Details",
          from: { name: "Recruiter", address: "hr@google.com" },
        },
      ]),
    });

    vi.mocked(getCollections).mockResolvedValueOnce({
      chunks: {
        aggregate: vi.fn().mockImplementation(() => {
          throw new Error("Vector index unsupported locally");
        }),
        find: chunksFind,
      } as any,
      emails: { find: emailsFind } as any,
    } as any);

    const results = await retrieveRelevantChunks({
      userId: mockUserId,
      query: "When is my interview?",
      limit: 5,
      minScore: 0.15,
    });

    expect(results).toHaveLength(1);
    expect(results[0]?.emailId).toBe(emailA.toString());
    expect(results[0]?.subject).toBe("Google Interview Details");
    // Tenant filter verification
    expect(chunksFind.mock.calls[0]?.[0].userId).toEqual(mockUserId);
    expect(emailsFind.mock.calls[0]?.[0].userId).toEqual(mockUserId);
  });

  it("POST /api/search rejects unauthenticated or invalid requests and returns matching results", async () => {
    vi.mocked(requireUser).mockRejectedValueOnce(unauthorized());
    const unauthRes = await (searchPost as any)(
      new Request("http://localhost:3000/api/search", {
        method: "POST",
        body: JSON.stringify({ query: "interview" }),
      })
    );
    expect(unauthRes.status).toBe(401);

    const badAccountRes = await (searchPost as any)(
      new Request("http://localhost:3000/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "interview", accountId: "bad-id" }),
      })
    );
    expect(badAccountRes.status).toBe(400);

    const text = "Internship application confirmation for Summer 2027.";
    vi.mocked(getCollections).mockResolvedValueOnce({
      chunks: {
        aggregate: vi.fn().mockReturnValue({
          toArray: vi.fn().mockResolvedValueOnce([
            {
              _id: new ObjectId(),
              emailId: mockEmailId,
              accountId: mockAccountId,
              text,
              category: "Jobs & Career",
              sentAt: new Date("2026-11-12T10:00:00Z"),
              score: 0.88,
            },
          ]),
        }),
      } as any,
      emails: {
        find: vi.fn().mockReturnValue({
          toArray: vi.fn().mockResolvedValueOnce([
            {
              _id: mockEmailId,
              subject: "Internship Application",
              from: { name: "Talent", address: "talent@acme.com" },
            },
          ]),
        }),
      } as any,
    } as any);

    const okRes = await (searchPost as any)(
      new Request("http://localhost:3000/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "Find internship emails", category: "Jobs & Career" }),
      })
    );
    expect(okRes.status).toBe(200);
    const data = await okRes.json();
    expect(data.count).toBe(1);
    expect(data.results[0].emailId).toBe(mockEmailId.toString());
  });

  it("POST /api/chat validates ownership of conversationId and persists grounded citations", async () => {
    const foreignConvId = new ObjectId();
    const convUpdateOne = vi.fn().mockResolvedValueOnce({ matchedCount: 0 });

    const mockCols1 = {
      chunks: {
        aggregate: vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValueOnce([]) }),
        find: vi.fn().mockReturnValue({
          limit: vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValueOnce([]) }),
        }),
      } as any,
      emails: { find: vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValueOnce([]) }) } as any,
      conversations: { updateOne: convUpdateOne } as any,
    } as any;

    vi.mocked(getCollections)
      .mockResolvedValueOnce(mockCols1)
      .mockResolvedValueOnce(mockCols1);

    const forbiddenRes = await (chatPost as any)(
      new Request("http://localhost:3000/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "When is my interview?", conversationId: foreignConvId.toString() }),
      })
    );
    expect(forbiddenRes.status).toBe(404);

    // Valid new conversation with retrieved evidence
    const convInsertOne = vi.fn().mockResolvedValueOnce({ insertedId: new ObjectId() });
    const mockCols2 = {
      chunks: {
        aggregate: vi.fn().mockReturnValue({
          toArray: vi.fn().mockResolvedValueOnce([
            {
              _id: new ObjectId(),
              emailId: mockEmailId,
              accountId: mockAccountId,
              text: "Your technical interview is on November 28 at 2:00 PM.",
              category: "Jobs & Career",
              sentAt: new Date("2026-11-20T10:00:00Z"),
              score: 0.91,
            },
          ]),
        }),
      } as any,
      emails: {
        find: vi.fn().mockReturnValue({
          toArray: vi.fn().mockResolvedValueOnce([
            {
              _id: mockEmailId,
              subject: "Technical Interview Schedule",
              from: { name: "HR", address: "hr@tech.io" },
            },
          ]),
        }),
      } as any,
      conversations: { insertOne: convInsertOne } as any,
    } as any;

    vi.mocked(getCollections)
      .mockResolvedValueOnce(mockCols2)
      .mockResolvedValueOnce(mockCols2);

    const okRes = await (chatPost as any)(
      new Request("http://localhost:3000/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "When is my interview?" }),
      })
    );
    expect(okRes.status).toBe(200);
    const body = await okRes.json();
    expect(body.hasEvidence).toBe(true);
    expect(body.citations).toHaveLength(1);
    expect(body.citations[0].emailId).toBe(mockEmailId.toString());
    expect(body.answer).toContain("November 28 at 2:00 PM");
  });

  it("GET /api/chat/history returns hydrated clickable citations scoped to user", async () => {
    const convId = new ObjectId();
    vi.mocked(getCollections).mockResolvedValueOnce({
      conversations: {
        findOne: vi.fn().mockResolvedValueOnce({
          _id: convId,
          userId: mockUserId,
          title: "Interview question",
          messages: [
            { role: "user", content: "When is my interview?", sourceEmailIds: [], at: new Date("2026-11-21T10:00:00Z") },
            { role: "assistant", content: "Confirmed for Friday.", sourceEmailIds: [mockEmailId], at: new Date("2026-11-21T10:00:01Z") },
          ],
        }),
      } as any,
      emails: {
        find: vi.fn().mockReturnValue({
          toArray: vi.fn().mockResolvedValueOnce([
            {
              _id: mockEmailId,
              subject: "Interview Invitation",
              from: { name: "Recruiter", address: "rec@co.com" },
              sentAt: new Date("2026-11-20T09:00:00Z"),
            },
          ]),
        }),
      } as any,
    } as any);

    const res = await (chatHistoryGet as any)(new Request("http://localhost:3000/api/chat/history"));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.conversationId).toBe(convId.toString());
    expect(data.messages[1].citations).toHaveLength(1);
    expect(data.messages[1].citations[0].emailId).toBe(mockEmailId.toString());
    expect(data.messages[1].citations[0].subject).toBe("Interview Invitation");
  });

  it("POST /api/search/reindex backfills missing chunks safely", async () => {
    vi.mocked(getCollections).mockResolvedValueOnce({
      emails: {
        find: vi.fn().mockReturnValue({
          sort: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              toArray: vi.fn().mockResolvedValueOnce([{ _id: mockEmailId }]),
            }),
          }),
        }),
      } as any,
      chunks: {
        find: vi.fn().mockReturnValue({
          toArray: vi.fn().mockResolvedValueOnce([{ emailId: mockEmailId }]),
        }),
      } as any,
    } as any);

    const res = await (reindexPost as any)(new Request("http://localhost:3000/api/search/reindex", { method: "POST" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.indexedEmails).toBe(0);
  });

  it("renders SearchView and RagAssistant UI with sample queries and clickable citation links", () => {
    const searchHtml = renderToStaticMarkup(React.createElement(SearchView));
    expect(searchHtml).toContain("When is my interview?");
    expect(searchHtml).toContain("Find internship emails");
    expect(searchHtml).toContain("Index Missing Emails");

    const chatHtml = renderToStaticMarkup(
      React.createElement(RagAssistant, {
        initialMessages: [
          { role: "user", content: "When is my interview?" },
          {
            role: "assistant",
            content: "Your interview is on Nov 28 [1].",
            citations: [
              {
                emailId: "abc123",
                subject: "Interview Invitation",
                sender: "HR Team",
                sentAt: "2026-11-20T10:00:00.000Z",
                relevanceScore: 0.92,
              },
            ],
          },
        ],
      })
    );
    expect(chatHtml).toContain("Source Citations (1)");
    expect(chatHtml).toContain('/inbox/abc123');
    expect(chatHtml).toContain("Interview Invitation");
  });
});

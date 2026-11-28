import { beforeEach, describe, expect, it, vi } from "vitest";
import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";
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
import { resetEnvCache } from "@/lib/env";
import { unauthorized } from "@/lib/errors";
import { apiHandler } from "@/lib/api";
import { redact, redactString } from "@/lib/logger";
import { checkRateLimit, enforceRateLimit, resetRateLimitStore } from "@/lib/security/rate-limit";
import { revokeAndDisconnectAccount, encryptCredentials } from "@/lib/providers/credentials";
import { exportUserData, deleteUserAccount } from "@/lib/security/privacy";
import { GET as exportRoute } from "@/app/api/user/export/route";
import { DELETE as deleteMeRoute } from "@/app/api/user/me/route";
import { POST as searchPost } from "@/app/api/search/route";
import { PrivacyControls } from "@/components/settings/privacy-controls";

describe("Phase 9 — Security, Privacy, Rate Limiting & Data Controls", () => {
  const mockUserId = new ObjectId();
  const mockAccountId = new ObjectId();

  beforeEach(() => {
    vi.resetAllMocks();
    resetRateLimitStore();
    resetEnvCache();
    process.env.MONGODB_URI = "mongodb+srv://u:p@cluster.mongodb.net/";
    process.env.AUTH_SECRET = "x".repeat(32);
    process.env.AUTH_GOOGLE_ID = "mock-google-client-id";
    process.env.AUTH_GOOGLE_SECRET = "mock-google-client-secret";
    process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");
    vi.mocked(requireUser).mockResolvedValue({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });
  });

  it("blocks cross-origin state-changing API requests (CSRF protection) while allowing same-origin", async () => {
    const handler = apiHandler(async () => NextResponse.json({ ok: true }));

    const crossOriginReq = new Request("http://localhost:3000/api/tasks", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "https://evil-attacker.example",
      },
    });
    const blockedRes = await handler(crossOriginReq, {});
    expect(blockedRes.status).toBe(403);
    const blockedBody = await blockedRes.json();
    expect(blockedBody.error.code).toBe("FORBIDDEN");

    const sameOriginReq = new Request("http://localhost:3000/api/tasks", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
      },
    });
    const okRes = await handler(sameOriginReq, {});
    expect(okRes.status).toBe(200);
  });

  it("enforces sliding-window rate limiting and sets Retry-After header on 429", async () => {
    const req = new Request("http://localhost:3000/api/search", { method: "POST" });

    expect(checkRateLimit("bucket:test", 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit("bucket:test", 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit("bucket:test", 2, 60_000).allowed).toBe(false);

    const limitedHandler = apiHandler(async (r) => {
      enforceRateLimit(r, "test-scope", { userId: "u1", limit: 1, windowMs: 30_000 });
      return NextResponse.json({ ok: true });
    });

    const first = await limitedHandler(req, {});
    expect(first.status).toBe(200);

    const second = await limitedHandler(req, {});
    expect(second.status).toBe(429);
    expect(second.headers.get("retry-after")).toBeTruthy();

    // Verify /api/search rejects excessive calls with 429
    vi.mocked(getCollections).mockResolvedValue({
      chunks: {
        aggregate: vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValue([]) }),
        find: vi.fn().mockReturnValue({
          limit: vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValue([]) }),
        }),
      } as any,
      emails: { find: vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValue([]) }) } as any,
    } as any);

    for (let i = 0; i < 30; i++) {
      const r = await (searchPost as any)(
        new Request("http://localhost:3000/api/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: "test" }),
        })
      );
      expect(r.status).toBe(200);
    }

    const rateLimitedSearch = await (searchPost as any)(
      new Request("http://localhost:3000/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "test" }),
      })
    );
    expect(rateLimitedSearch.status).toBe(429);
  });

  it("scrubs secrets, connection strings, and email content from logs and error messages", () => {
    const err = new Error(
      "Failed connecting to mongodb+srv://admin:SuperSecret123@cluster.mongodb.net/ with Bearer ya29.abc.def and access_token=tok123 GOCSPX-secretVal"
    );
    const cleanErr = redact(err) as { name: string; message: string };
    expect(cleanErr.message).not.toContain("SuperSecret123");
    expect(cleanErr.message).not.toContain("ya29.abc.def");
    expect(cleanErr.message).not.toContain("tok123");
    expect(cleanErr.message).not.toContain("GOCSPX-secretVal");

    const redactedObj = redact({
      summary: "Confidential HR salary",
      prompt: "Find my tax docs",
      encryptedCredentials: "v1.iv.tag.ct",
      codeVerifier: "secret-verifier",
      userId: "123",
    }) as Record<string, unknown>;

    expect(redactedObj).toEqual({
      summary: "[redacted]",
      prompt: "[redacted]",
      encryptedCredentials: "[redacted]",
      codeVerifier: "[redacted]",
      userId: "123",
    });

    expect(redactString("Authorization: Bearer secret_jwt_token")).toBe("Authorization: Bearer [redacted]");
  });

  it("wipes encryptedCredentials in MongoDB when disconnecting an email account", async () => {
    const encrypted = encryptCredentials({
      accessToken: "ya29.secret",
      refreshToken: "1//secret",
      expiresAt: new Date(Date.now() + 3600_000),
      tokenType: "Bearer",
      scope: ["gmail.readonly"],
    });

    const accountsUpdateOne = vi.fn().mockResolvedValueOnce({ matchedCount: 1 });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(null, { status: 200 }));

    vi.mocked(getCollections).mockResolvedValueOnce({
      accounts: {
        findOne: vi.fn().mockResolvedValueOnce({
          _id: mockAccountId,
          userId: mockUserId,
          provider: "gmail",
          encryptedCredentials: encrypted,
        }),
        updateOne: accountsUpdateOne,
      } as any,
    } as any);

    await revokeAndDisconnectAccount(mockAccountId, mockUserId);

    expect(accountsUpdateOne).toHaveBeenCalledWith(
      { _id: mockAccountId, userId: mockUserId },
      expect.objectContaining({
        $set: expect.objectContaining({
          status: "disconnected",
          encryptedCredentials: "",
          syncEnabled: false,
        }),
      })
    );
    fetchSpy.mockRestore();
  });

  it("exports user data strictly scoped to userId with zero OAuth credentials exposed", async () => {
    vi.mocked(requireUser).mockRejectedValueOnce(unauthorized());
    const unauthRes = await (exportRoute as any)(new Request("http://localhost:3000/api/user/export"));
    expect(unauthRes.status).toBe(401);

    const makeCursor = (docs: any[]) => ({
      sort: vi.fn().mockReturnValue({
        limit: vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValueOnce(docs) }),
        toArray: vi.fn().mockResolvedValueOnce(docs),
      }),
      toArray: vi.fn().mockResolvedValueOnce(docs),
    });

    const mockCols = {
      users: {
        findOne: vi.fn().mockResolvedValueOnce({
          _id: mockUserId,
          email: "user@example.com",
          name: "Test User",
          createdAt: new Date("2026-11-01T00:00:00Z"),
          lastLoginAt: new Date("2026-11-27T00:00:00Z"),
        }),
      } as any,
      accounts: {
        find: vi.fn().mockReturnValue(
          makeCursor([
            {
              _id: mockAccountId,
              provider: "gmail",
              emailAddress: "user@gmail.com",
              authType: "oauth",
              scopes: ["gmail.readonly"],
              status: "connected",
              syncEnabled: true,
              lastSyncAt: null,
              createdAt: new Date("2026-11-01T00:00:00Z"),
              encryptedCredentials: "SHOULD_NEVER_BE_EXPORTED",
            },
          ])
        ),
      } as any,
      emails: { find: vi.fn().mockReturnValue(makeCursor([])) } as any,
      analysis: { find: vi.fn().mockReturnValue(makeCursor([])) } as any,
      tasks: { find: vi.fn().mockReturnValue(makeCursor([])) } as any,
      deadlines: { find: vi.fn().mockReturnValue(makeCursor([])) } as any,
      notifications: { find: vi.fn().mockReturnValue(makeCursor([])) } as any,
      conversations: { find: vi.fn().mockReturnValue(makeCursor([])) } as any,
      audit: {
        find: vi.fn().mockReturnValue(makeCursor([])),
        insertOne: vi.fn().mockResolvedValueOnce({ acknowledged: true }),
      } as any,
    };

    vi.mocked(getCollections).mockResolvedValue(mockCols as any);

    const exported = await exportUserData(mockUserId);
    expect(JSON.stringify(exported)).not.toContain("SHOULD_NEVER_BE_EXPORTED");
    expect(exported.connectedAccounts).toHaveLength(1);
    expect(exported.user.email).toBe("user@example.com");

    // Re-seed audit insertOne/find for route test
    mockCols.users.findOne.mockResolvedValueOnce({
      _id: mockUserId,
      email: "user@example.com",
      name: "Test User",
      createdAt: new Date(),
      lastLoginAt: new Date(),
    });
    mockCols.accounts.find.mockReturnValueOnce(makeCursor([]));
    mockCols.emails.find.mockReturnValueOnce(makeCursor([]));
    mockCols.analysis.find.mockReturnValueOnce(makeCursor([]));
    mockCols.tasks.find.mockReturnValueOnce(makeCursor([]));
    mockCols.deadlines.find.mockReturnValueOnce(makeCursor([]));
    mockCols.notifications.find.mockReturnValueOnce(makeCursor([]));
    mockCols.conversations.find.mockReturnValueOnce(makeCursor([]));
    mockCols.audit.find.mockReturnValueOnce(makeCursor([]));

    const routeRes = await (exportRoute as any)(new Request("http://localhost:3000/api/user/export"));
    expect(routeRes.status).toBe(200);
    expect(routeRes.headers.get("content-disposition")).toContain("mailmind-data-export.json");
    expect(routeRes.headers.get("cache-control")).toBe("no-store");
  });

  it("purges all user collections and deletes user account cleanly on DELETE /api/user/me", async () => {
    const delResult = { deletedCount: 3 };
    const accountsDeleteMany = vi.fn().mockResolvedValue({ deletedCount: 1 });
    const usersDeleteOne = vi.fn().mockResolvedValue({ deletedCount: 1 });
    const auditDeleteMany = vi.fn().mockResolvedValue({ deletedCount: 2 });

    const mockCols = {
      accounts: {
        find: vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValue([]) }),
        deleteMany: accountsDeleteMany,
      } as any,
      emails: { deleteMany: vi.fn().mockResolvedValue(delResult) } as any,
      analysis: { deleteMany: vi.fn().mockResolvedValue(delResult) } as any,
      chunks: { deleteMany: vi.fn().mockResolvedValue(delResult) } as any,
      tasks: { deleteMany: vi.fn().mockResolvedValue(delResult) } as any,
      deadlines: { deleteMany: vi.fn().mockResolvedValue(delResult) } as any,
      notifications: { deleteMany: vi.fn().mockResolvedValue(delResult) } as any,
      conversations: { deleteMany: vi.fn().mockResolvedValue(delResult) } as any,
      syncJobs: { deleteMany: vi.fn().mockResolvedValue(delResult) } as any,
      audit: {
        insertOne: vi.fn().mockResolvedValue({ acknowledged: true }),
        deleteMany: auditDeleteMany,
      } as any,
      users: { deleteOne: usersDeleteOne } as any,
    };

    vi.mocked(getCollections).mockResolvedValue(mockCols as any);

    await deleteUserAccount(mockUserId);
    expect(accountsDeleteMany).toHaveBeenCalledWith({ userId: mockUserId });
    expect(auditDeleteMany).toHaveBeenCalledWith({ userId: mockUserId });
    expect(usersDeleteOne).toHaveBeenCalledWith({ _id: mockUserId });

    const delRes = await (deleteMeRoute as any)(
      new Request("http://localhost:3000/api/user/me?scope=data", { method: "DELETE" })
    );
    expect(delRes.status).toBe(200);
    const delBody = await delRes.json();
    expect(delBody.success).toBe(true);
    expect(delBody.scope).toBe("data");
    expect(delBody.deletedEmails).toBe(3);
  });

  it("renders PrivacyControls UI with export, purge, delete, and security activity log", () => {
    const html = renderToStaticMarkup(
      React.createElement(PrivacyControls, {
        initialAuditEvents: [
          {
            id: "ev1",
            action: "user.data_exported",
            resource: "user_data",
            at: "2026-11-27T00:00:00.000Z",
          },
        ],
      })
    );

    expect(html).toContain("AES-256-GCM Credential Encryption");
    expect(html).toContain("Export My Data (JSON)");
    expect(html).toContain("Purge Synced Email Data");
    expect(html).toContain("Delete Account");
    expect(html).toContain("user.data_exported");
  });
});

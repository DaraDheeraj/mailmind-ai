import { beforeEach, describe, expect, it, vi } from "vitest";
import { ObjectId } from "mongodb";

vi.mock("@/lib/auth/session", () => ({
  requireUser: vi.fn(),
}));

vi.mock("@/lib/db/collections", () => ({
  getCollections: vi.fn(),
  scoped: vi.fn((userId, filter = {}) => ({ ...filter, userId })),
}));

vi.mock("@/lib/providers/credentials", () => ({
  revokeAndDisconnectAccount: vi.fn().mockResolvedValue(undefined),
}));

import { requireUser } from "@/lib/auth/session";
import { getCollections } from "@/lib/db/collections";
import { revokeAndDisconnectAccount } from "@/lib/providers/credentials";
import { unauthorized } from "@/lib/errors";
import { GET as getAccounts } from "@/app/api/accounts/route";
import { DELETE as deleteAccount, PATCH as patchAccount } from "@/app/api/accounts/[id]/route";

describe("Phase 2 — Accounts API", () => {
  const mockUserId = new ObjectId();
  const mockAccountId = new ObjectId();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET /api/accounts returns 401 when user is not authenticated", async () => {
    vi.mocked(requireUser).mockRejectedValueOnce(unauthorized());
    const req = new Request("http://localhost:3000/api/accounts");
    const res = await (getAccounts as any)(req, {});
    expect(res.status).toBe(401);
  });

  it("GET /api/accounts lists accounts without exposing credentials", async () => {
    vi.mocked(requireUser).mockResolvedValueOnce({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });

    const mockAccountDoc = {
      _id: mockAccountId,
      provider: "gmail",
      emailAddress: "mailbox@example.com",
      authType: "oauth",
      scopes: ["gmail.readonly"],
      status: "connected",
      syncEnabled: true,
      lastSyncAt: new Date("2026-11-01T10:00:00Z"),
      lastError: null,
      createdAt: new Date("2026-11-01T09:00:00Z"),
      updatedAt: new Date("2026-11-01T10:00:00Z"),
    };

    const toArray = vi.fn().mockResolvedValueOnce([mockAccountDoc]);
    const sort = vi.fn().mockReturnValue({ toArray });
    const find = vi.fn().mockReturnValue({ sort });

    vi.mocked(getCollections).mockResolvedValueOnce({
      accounts: { find } as any,
    } as any);

    const req = new Request("http://localhost:3000/api/accounts");
    const res = await (getAccounts as any)(req, {});
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.accounts).toHaveLength(1);
    expect(body.accounts[0]).toMatchObject({
      id: mockAccountId.toString(),
      emailAddress: "mailbox@example.com",
      provider: "gmail",
      status: "connected",
    });
    // Crucial security invariant: raw ciphertext or tokens must never be present
    expect(body.accounts[0].encryptedCredentials).toBeUndefined();
  });

  it("DELETE /api/accounts/[id] rejects invalid ObjectId with 400", async () => {
    const req = new Request("http://localhost:3000/api/accounts/invalid-id", { method: "DELETE" });
    const res = await (deleteAccount as any)(req, { params: Promise.resolve({ id: "invalid-id" }) });
    expect(res.status).toBe(400);
  });

  it("DELETE /api/accounts/[id] revokes credentials and disconnects account", async () => {
    vi.mocked(requireUser).mockResolvedValueOnce({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });

    const req = new Request(`http://localhost:3000/api/accounts/${mockAccountId.toString()}`, { method: "DELETE" });
    const res = await (deleteAccount as any)(req, {
      params: Promise.resolve({ id: mockAccountId.toString() }),
    });

    expect(res.status).toBe(200);
    expect(revokeAndDisconnectAccount).toHaveBeenCalledWith(mockAccountId, mockUserId);
  });

  it("PATCH /api/accounts/[id] updates syncEnabled", async () => {
    vi.mocked(requireUser).mockResolvedValueOnce({
      userId: mockUserId,
      email: "user@example.com",
      name: "Test User",
    });

    const findOneAndUpdate = vi.fn().mockResolvedValueOnce({
      _id: mockAccountId,
      provider: "gmail",
      emailAddress: "mailbox@example.com",
      status: "connected",
      syncEnabled: false,
      lastSyncAt: null,
    });

    vi.mocked(getCollections).mockResolvedValueOnce({
      accounts: { findOneAndUpdate } as any,
    } as any);

    const req = new Request(`http://localhost:3000/api/accounts/${mockAccountId.toString()}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ syncEnabled: false }),
    });

    const res = await (patchAccount as any)(req, {
      params: Promise.resolve({ id: mockAccountId.toString() }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.account.syncEnabled).toBe(false);
  });
});

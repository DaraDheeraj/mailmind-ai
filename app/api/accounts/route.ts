import { NextResponse } from "next/server";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { getCollections, scoped } from "@/lib/db/collections";

export const dynamic = "force-dynamic";

/**
 * GET /api/accounts
 * Lists all connected email accounts for the authenticated user.
 * Sensitive encrypted credentials are systematically omitted.
 */
export const GET = apiHandler(async () => {
  const { userId } = await requireUser();
  const { accounts } = await getCollections();

  const userAccounts = await accounts
    .find(scoped(userId), {
      projection: {
        _id: 1,
        provider: 1,
        emailAddress: 1,
        authType: 1,
        scopes: 1,
        status: 1,
        syncEnabled: 1,
        lastSyncAt: 1,
        lastError: 1,
        createdAt: 1,
        updatedAt: 1,
      },
    })
    .sort({ createdAt: -1 })
    .toArray();

  const formatted = userAccounts.map((a) => ({
    id: a._id.toString(),
    provider: a.provider,
    emailAddress: a.emailAddress,
    authType: a.authType,
    scopes: a.scopes,
    status: a.status,
    syncEnabled: a.syncEnabled,
    lastSyncAt: a.lastSyncAt,
    lastError: a.lastError,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  }));

  return NextResponse.json({ accounts: formatted });
});

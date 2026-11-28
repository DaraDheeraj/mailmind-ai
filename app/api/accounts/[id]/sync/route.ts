import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { getCollections, scoped } from "@/lib/db/collections";
import { badRequest, notFound } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { logAuditEvent } from "@/lib/security/audit";
import { inngest } from "@/workers/client";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/accounts/[id]/sync
 * Triggers manual email synchronization for a connected account.
 */
export const POST = apiHandler(async (req, context) => {
  const { id } = await (context as RouteParams).params;
  if (!ObjectId.isValid(id)) throw badRequest("Invalid account ID");

  const { userId } = await requireUser();
  enforceRateLimit(req, "account-sync", { userId: userId.toString(), limit: 10, windowMs: 60_000 });
  const accountId = new ObjectId(id);

  const { accounts } = await getCollections();
  const account = await accounts.findOne(
    scoped(userId, { _id: accountId, status: { $ne: "disconnected" } })
  );

  if (!account) throw notFound("Connected account not found");

  // Determine if this is an initial or incremental sync based on lastSyncAt
  const eventName = account.lastSyncAt ? "email/sync.incremental" : "email/sync.initial";

  await inngest.send({
    name: eventName,
    data: {
      accountId: accountId.toString(),
      userId: userId.toString(),
    },
  });

  await logAuditEvent(userId, "sync.manual_triggered", id, { eventName });

  return NextResponse.json({
    success: true,
    message: `Synchronization job '${eventName}' dispatched`,
  });
});

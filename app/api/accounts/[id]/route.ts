import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { getCollections, scoped } from "@/lib/db/collections";
import { badRequest, notFound } from "@/lib/errors";
import { revokeAndDisconnectAccount } from "@/lib/providers/credentials";
import { logAuditEvent } from "@/lib/security/audit";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  syncEnabled: z.boolean().optional(),
});

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * DELETE /api/accounts/[id]
 * Revokes provider credentials and marks the account disconnected.
 */
export const DELETE = apiHandler(async (_req, context) => {
  const { id } = await (context as RouteParams).params;
  if (!ObjectId.isValid(id)) throw badRequest("Invalid account ID");

  const { userId } = await requireUser();
  const accountId = new ObjectId(id);

  await revokeAndDisconnectAccount(accountId, userId);
  await logAuditEvent(userId, "account.disconnected", id);

  return NextResponse.json({ success: true, message: "Account disconnected successfully" });
});

/**
 * PATCH /api/accounts/[id]
 * Updates account settings (e.g., syncEnabled toggle).
 */
export const PATCH = apiHandler(async (req, context) => {
  const { id } = await (context as RouteParams).params;
  if (!ObjectId.isValid(id)) throw badRequest("Invalid account ID");

  const { userId } = await requireUser();
  const accountId = new ObjectId(id);

  const body = await req.json();
  const data = patchSchema.parse(body);

  const { accounts } = await getCollections();

  const updateFields: Record<string, any> = { updatedAt: new Date() };
  if (typeof data.syncEnabled === "boolean") {
    updateFields.syncEnabled = data.syncEnabled;
  }

  const result = await accounts.findOneAndUpdate(
    scoped(userId, { _id: accountId, status: { $ne: "disconnected" } }),
    { $set: updateFields },
    { returnDocument: "after" }
  );

  if (!result) throw notFound("Account not found or is disconnected");

  return NextResponse.json({
    account: {
      id: result._id.toString(),
      provider: result.provider,
      emailAddress: result.emailAddress,
      status: result.status,
      syncEnabled: result.syncEnabled,
      lastSyncAt: result.lastSyncAt,
    },
  });
});

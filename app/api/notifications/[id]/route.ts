import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { getCollections, scoped } from "@/lib/db/collections";
import { badRequest, notFound } from "@/lib/errors";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

const patchNotificationSchema = z.object({
  read: z.boolean(),
});

/**
 * PATCH /api/notifications/[id]
 * Marks a single notification read or unread.
 */
export const PATCH = apiHandler(async (req, context) => {
  const { userId } = await requireUser();
  const { id } = await (context as RouteParams).params;
  if (!ObjectId.isValid(id)) throw badRequest("Invalid notification ID");

  const body = await req.json();
  const { read } = patchNotificationSchema.parse(body);

  const { notifications } = await getCollections();
  const res = await notifications.findOneAndUpdate(
    scoped(userId, { _id: new ObjectId(id) }),
    { $set: { read } },
    { returnDocument: "after" }
  );

  if (!res) throw notFound("Notification not found");

  return NextResponse.json({
    notification: {
      id: res._id.toString(),
      read: res.read,
    },
  });
});

/**
 * DELETE /api/notifications/[id]
 * Deletes/dismisses a notification scoped to the authenticated user.
 */
export const DELETE = apiHandler(async (_req, context) => {
  const { userId } = await requireUser();
  const { id } = await (context as RouteParams).params;
  if (!ObjectId.isValid(id)) throw badRequest("Invalid notification ID");

  const { notifications } = await getCollections();
  const res = await notifications.deleteOne(scoped(userId, { _id: new ObjectId(id) }));

  if (res.deletedCount === 0) throw notFound("Notification not found");

  return NextResponse.json({ success: true });
});


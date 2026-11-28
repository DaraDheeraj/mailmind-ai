import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { getCollections, scoped } from "@/lib/db/collections";
import { badRequest, notFound } from "@/lib/errors";
import { normalizeTimezone } from "@/lib/utils/timezone";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

const updateDeadlineSchema = z.object({
  status: z.enum(["candidate", "confirmed", "dismissed"]).optional(),
  reminderEnabled: z.boolean().optional(),
  timezone: z.string().optional(),
});

/**
 * PATCH /api/deadlines/[id]
 * Confirms, updates timezone/reminders, or dismisses an extracted deadline.
 */
export const PATCH = apiHandler(async (req, context) => {
  const { userId } = await requireUser();
  const { id } = await (context as RouteParams).params;
  if (!ObjectId.isValid(id)) throw badRequest("Invalid deadline ID");

  const deadlineId = new ObjectId(id);
  const body = await req.json();
  const data = updateDeadlineSchema.parse(body);

  const updates: Record<string, any> = {};
  if (data.status) updates.status = data.status;
  if (typeof data.reminderEnabled === "boolean") updates.reminderEnabled = data.reminderEnabled;
  if (data.timezone) updates.timezone = normalizeTimezone(data.timezone);

  const { deadlines } = await getCollections();
  const res = await deadlines.findOneAndUpdate(
    scoped(userId, { _id: deadlineId }),
    { $set: updates },
    { returnDocument: "after" }
  );

  if (!res) throw notFound("Deadline not found");

  return NextResponse.json({
    deadline: {
      id: res._id.toString(),
      title: res.title,
      dueAt: res.dueAt.toISOString(),
      timezone: normalizeTimezone(res.timezone),
      status: res.status,
      reminderEnabled: res.reminderEnabled,
    },
  });
});

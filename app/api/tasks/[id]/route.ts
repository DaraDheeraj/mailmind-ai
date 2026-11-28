import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { getCollections, scoped } from "@/lib/db/collections";
import { badRequest, notFound } from "@/lib/errors";
import { PRIORITY_LEVELS } from "@/constants";
import { isItemOverdue, normalizeTimezone } from "@/lib/utils/timezone";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

const updateTaskSchema = z.object({
  status: z.enum(["suggested", "pending", "done", "dismissed"]).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  priority: z.enum(PRIORITY_LEVELS).optional(),
  timezone: z.string().optional(),
  dueAt: z
    .string()
    .refine((v) => !isNaN(new Date(v).getTime()), "Invalid due date")
    .nullable()
    .optional(),
});

/**
 * PATCH /api/tasks/[id]
 * Updates a task's status, completion, priority, timezone, title, or due date.
 */
export const PATCH = apiHandler(async (req, context) => {
  const { userId } = await requireUser();
  const { id } = await (context as RouteParams).params;
  if (!ObjectId.isValid(id)) throw badRequest("Invalid task ID");

  const taskId = new ObjectId(id);
  const body = await req.json();
  const data = updateTaskSchema.parse(body);

  const updates: Record<string, any> = { updatedAt: new Date() };
  if (data.status) updates.status = data.status;
  if (data.title) updates.title = data.title;
  if (data.priority) updates.priority = data.priority;
  if (data.timezone) updates.timezone = normalizeTimezone(data.timezone);
  if (typeof data.description !== "undefined") updates.description = data.description;
  if (typeof data.dueAt !== "undefined") {
    updates.dueAt = data.dueAt ? new Date(data.dueAt) : null;
  }

  const { tasks } = await getCollections();
  const res = await tasks.findOneAndUpdate(
    scoped(userId, { _id: taskId }),
    { $set: updates },
    { returnDocument: "after" }
  );

  if (!res) throw notFound("Task not found");

  return NextResponse.json({
    task: {
      id: res._id.toString(),
      title: res.title,
      description: res.description,
      priority: res.priority ?? "Medium",
      timezone: normalizeTimezone(res.timezone),
      status: res.status,
      dueAt: res.dueAt ? res.dueAt.toISOString() : null,
      isOverdue: isItemOverdue(res.dueAt, res.status),
      updatedAt: res.updatedAt.toISOString(),
    },
  });
});

/**
 * DELETE /api/tasks/[id]
 * Removes a task scoped to the authenticated user.
 */
export const DELETE = apiHandler(async (_req, context) => {
  const { userId } = await requireUser();
  const { id } = await (context as RouteParams).params;
  if (!ObjectId.isValid(id)) throw badRequest("Invalid task ID");

  const taskId = new ObjectId(id);
  const { tasks } = await getCollections();
  const res = await tasks.deleteOne(scoped(userId, { _id: taskId }));

  if (res.deletedCount === 0) throw notFound("Task not found");

  return NextResponse.json({ success: true, message: "Task deleted" });
});

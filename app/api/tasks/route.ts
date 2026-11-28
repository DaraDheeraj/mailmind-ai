import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import crypto from "crypto";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { getCollections, scoped } from "@/lib/db/collections";
import { notFound } from "@/lib/errors";
import { PRIORITY_LEVELS, type PriorityLevel } from "@/constants";
import { isItemOverdue, normalizeTimezone } from "@/lib/utils/timezone";
import type { TaskDoc } from "@/types/models";

export const dynamic = "force-dynamic";

const createTaskSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(200),
  description: z.string().trim().max(2000).optional(),
  dueAt: z
    .string()
    .refine((v) => !isNaN(new Date(v).getTime()), "Invalid due date")
    .optional(),
  priority: z.enum(PRIORITY_LEVELS).optional(),
  timezone: z.string().optional(),
  emailId: z.string().optional(),
});

/**
 * GET /api/tasks
 * Lists tasks for the authenticated user, optionally filtered by status, priority, or overdue.
 * Enriches tasks with parent source email information for full traceability.
 */
export const GET = apiHandler(async (req) => {
  const { userId } = await requireUser();
  const url = new URL(req.url);
  const statusParam = url.searchParams.get("status");
  const priorityParam = url.searchParams.get("priority");
  const overdueParam = url.searchParams.get("overdue") === "true";

  const filter: Record<string, unknown> = {};
  if (statusParam && ["suggested", "pending", "done", "dismissed"].includes(statusParam)) {
    filter.status = statusParam;
  }
  if (priorityParam && (PRIORITY_LEVELS as readonly string[]).includes(priorityParam)) {
    filter.priority = priorityParam;
  }

  const now = new Date();
  if (overdueParam) {
    filter.dueAt = { $ne: null, $lt: now };
    filter.status = { $nin: ["done", "dismissed"] };
  }

  const { tasks, emails } = await getCollections();

  const userTasks = await tasks
    .find(scoped(userId, filter as any))
    .sort({ dueAt: 1, createdAt: -1 })
    .toArray();

  const emailIds = userTasks.map((t) => t.emailId).filter((id): id is ObjectId => id !== null);
  const emailDocs =
    emailIds.length > 0 && emails
      ? await emails
          .find(scoped(userId, { _id: { $in: emailIds } }), { projection: { subject: 1, from: 1 } })
          .toArray()
      : [];

  const emailMap = new Map(emailDocs.map((e) => [e._id.toString(), e]));

  const formatted = userTasks.map((t) => {
    const parentEmail = t.emailId ? emailMap.get(t.emailId.toString()) : null;
    const isOverdue = isItemOverdue(t.dueAt, t.status, now);
    return {
      id: t._id.toString(),
      title: t.title,
      description: t.description,
      dueAt: t.dueAt ? t.dueAt.toISOString() : null,
      timezone: normalizeTimezone(t.timezone),
      priority: (t.priority ?? "Medium") as PriorityLevel,
      status: t.status,
      isOverdue,
      confidence: t.confidence,
      evidence: t.evidence,
      createdAt: t.createdAt.toISOString(),
      sourceEmail: parentEmail
        ? {
            id: t.emailId!.toString(),
            subject: parentEmail.subject,
            from: parentEmail.from.name || parentEmail.from.address,
          }
        : null,
    };
  });

  return NextResponse.json({ tasks: formatted });
});

/**
 * POST /api/tasks
 * Creates a new user task manually (or linked to a verified user-owned email).
 */
export const POST = apiHandler(async (req) => {
  const { userId } = await requireUser();
  const body = await req.json();
  const data = createTaskSchema.parse(body);

  const { tasks, emails } = await getCollections();
  const now = new Date();

  let emailObjectId: ObjectId | null = null;
  if (data.emailId && ObjectId.isValid(data.emailId)) {
    emailObjectId = new ObjectId(data.emailId);
    if (emails) {
      const owned = await emails.findOne(scoped(userId, { _id: emailObjectId }), {
        projection: { _id: 1 },
      });
      if (!owned) throw notFound("Source email not found");
    }
  }

  const normalizedTz = normalizeTimezone(data.timezone);
  const priority: PriorityLevel = data.priority ?? "Medium";

  // Deterministic dedupeKey when linked to a source email; unique key for manual standalone tasks
  const dedupeKey = emailObjectId
    ? `task_${crypto
        .createHash("sha256")
        .update(`${emailObjectId.toString()}_${data.title.toLowerCase()}`)
        .digest("hex")
        .slice(0, 16)}`
    : `manual_${crypto.randomUUID()}`;

  const doc: Omit<TaskDoc, "_id"> = {
    userId,
    emailId: emailObjectId,
    title: data.title,
    description: data.description || null,
    dueAt: data.dueAt ? new Date(data.dueAt) : null,
    timezone: normalizedTz,
    priority,
    status: "pending",
    confidence: 1.0,
    evidence: null,
    dedupeKey,
    createdAt: now,
    updatedAt: now,
  };

  const res = await tasks.insertOne({ _id: new ObjectId(), ...doc });

  return NextResponse.json({
    task: {
      id: res.insertedId.toString(),
      ...doc,
      dueAt: doc.dueAt ? doc.dueAt.toISOString() : null,
      isOverdue: isItemOverdue(doc.dueAt, doc.status, now),
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
      sourceEmail: null,
    },
  });
});

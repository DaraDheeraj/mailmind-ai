import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { getCollections, scoped } from "@/lib/db/collections";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { logAuditEvent } from "@/lib/security/audit";
import { inngest } from "@/workers/client";

export const dynamic = "force-dynamic";

const BatchAnalysisSchema = z.object({
  emailIds: z
    .array(z.string().regex(/^[0-9a-fA-F]{24}$/, "Must be a valid 24-char ObjectId"))
    .min(1, "At least one email ID is required")
    .max(100, "Maximum batch size is 100"),
});

/**
 * POST /api/analysis/batch
 * Enqueues asynchronous batch AI/ML analysis for the specified email IDs.
 */
export const POST = apiHandler(async (req: Request) => {
  const { userId } = await requireUser();
  enforceRateLimit(req, "analysis-batch", { userId: userId.toString(), limit: 10, windowMs: 60_000 });
  const json = await req.json();
  const { emailIds } = BatchAnalysisSchema.parse(json);

  const { emails, analysis } = await getCollections();
  const objectIds = emailIds.map((id) => new ObjectId(id));

  // Verify ownership: only process emails belonging to the authenticated user
  const ownedDocs = await emails
    .find(scoped(userId, { _id: { $in: objectIds } }), { projection: { _id: 1 } })
    .toArray();

  const verifiedIds = ownedDocs.map((d) => d._id.toString());

  if (verifiedIds.length > 0) {
    // Mark records as pending in analysis collection
    const now = new Date();
    await Promise.all(
      verifiedIds.map((idStr) =>
        analysis.updateOne(
          { emailId: new ObjectId(idStr) },
          {
            $set: {
              userId,
              emailId: new ObjectId(idStr),
              status: "pending",
              updatedAt: now,
            },
          },
          { upsert: true }
        )
      )
    );

    // Queue Inngest batch analysis function
    await inngest.send({
      name: "email/analyze.batch",
      data: {
        userId: userId.toString(),
        emailIds: verifiedIds,
      },
    });
    await logAuditEvent(userId, "analysis.batch_queued", "emails", { count: verifiedIds.length });
  }

  return NextResponse.json({
    success: true,
    queued: true,
    count: verifiedIds.length,
    emailIds: verifiedIds,
  });
});


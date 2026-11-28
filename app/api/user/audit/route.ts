import { NextResponse } from "next/server";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { getCollections, scoped } from "@/lib/db/collections";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/audit
 * Returns recent security and privacy audit events for the authenticated user.
 */
export const GET = apiHandler(async () => {
  const { userId } = await requireUser();
  const { audit } = await getCollections();

  const events = await audit
    .find(scoped(userId))
    .sort({ at: -1 })
    .limit(30)
    .toArray();

  return NextResponse.json({
    events: events.map((ev) => ({
      id: ev._id.toString(),
      action: ev.action,
      resource: ev.resource ?? null,
      meta: ev.meta ?? null,
      at: ev.at.toISOString(),
    })),
  });
});


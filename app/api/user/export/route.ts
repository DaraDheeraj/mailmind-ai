import { NextResponse } from "next/server";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { exportUserData } from "@/lib/security/privacy";

export const dynamic = "force-dynamic";

/**
 * GET /api/user/export
 * Exports all user-owned data as a downloadable JSON archive (OAuth tokens strictly excluded).
 */
export const GET = apiHandler(async (req) => {
  const { userId } = await requireUser();
  enforceRateLimit(req, "user-export", { userId: userId.toString(), limit: 5, windowMs: 60_000 });

  const payload = await exportUserData(userId);
  const body = JSON.stringify(payload, null, 2);

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="mailmind-data-export.json"',
      "Cache-Control": "no-store",
    },
  });
});


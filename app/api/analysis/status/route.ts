import { NextResponse } from "next/server";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { getAnalysisStatusStats } from "@/lib/analysis/service";

export const dynamic = "force-dynamic";

/**
 * GET /api/analysis/status
 * Retrieves user-level aggregate intelligence metrics: total emails, completed analyses,
 * pending jobs, failed jobs, category breakdown, and priority distribution.
 */
export const GET = apiHandler(async () => {
  const { userId } = await requireUser();
  const stats = await getAnalysisStatusStats(userId);

  return NextResponse.json({
    success: true,
    stats,
  });
});


import { NextResponse } from "next/server";
import { z } from "zod";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { getCollections, scoped } from "@/lib/db/collections";
import { notFound } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { deleteUserAccount, purgeUserEmailData } from "@/lib/security/privacy";

export const dynamic = "force-dynamic";

const deleteSchema = z.object({
  scope: z.enum(["data", "account"]).default("account"),
});

export const GET = apiHandler(async () => {
  const { userId } = await requireUser();
  const { users, accounts } = await getCollections();
  const user = await users.findOne(
    { _id: userId },
    { projection: { email: 1, name: 1, image: 1, createdAt: 1, lastLoginAt: 1 } }
  );
  if (!user) throw notFound("User not found");
  const connectedAccounts = await accounts.countDocuments(
    scoped(userId, { status: { $ne: "disconnected" } })
  );
  return NextResponse.json({
    user: {
      id: user._id.toString(),
      email: user.email,
      name: user.name,
      image: user.image,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
    },
    connectedAccounts,
  });
});

/**
 * DELETE /api/user/me
 * Supports scope="data" (purge synced mailboxes, emails, AI & tasks) or scope="account" (full account deletion).
 */
export const DELETE = apiHandler(async (req) => {
  const { userId } = await requireUser();
  enforceRateLimit(req, "user-delete", { userId: userId.toString(), limit: 5, windowMs: 60_000 });

  const url = new URL(req.url);
  const scopeParam = url.searchParams.get("scope");
  let rawScope: unknown = scopeParam;

  if (!rawScope) {
    try {
      const json = await req.json();
      rawScope = json?.scope;
    } catch {
      rawScope = "account";
    }
  }

  const { scope } = deleteSchema.parse({ scope: rawScope || "account" });

  if (scope === "data") {
    const summary = await purgeUserEmailData(userId);
    return NextResponse.json({
      success: true,
      scope: "data",
      ...summary,
    });
  }

  await deleteUserAccount(userId);

  const res = NextResponse.json({
    success: true,
    scope: "account",
    message: "Account and all associated data deleted",
  });

  // Clear Auth.js session cookies
  res.cookies.delete("authjs.session-token");
  res.cookies.delete("__Secure-authjs.session-token");
  return res;
});

import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth/session";
import { getCollections, scoped } from "@/lib/db/collections";
import { logger } from "@/lib/logger";
import { AppError } from "@/lib/errors";
import { GmailProviderAdapter } from "@/lib/providers/gmail";
import { encryptCredentials } from "@/lib/providers/credentials";
import { logAuditEvent } from "@/lib/security/audit";
import { inngest } from "@/workers/client";

export const dynamic = "force-dynamic";

/**
 * GET /api/accounts/gmail/callback
 * Validates state and PKCE verifier, exchanges code for OAuth tokens,
 * encrypts credentials with AES-256-GCM, and upserts the connected account.
 */
export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const searchParams = url.searchParams;
  const errorParam = searchParams.get("error");

  const settingsUrl = new URL("/settings", req.nextUrl.origin);

  if (errorParam) {
    logger.warn("gmail.callback_provider_error", { error: errorParam });
    settingsUrl.searchParams.set("error", `Google denied access: ${errorParam}`);
    return NextResponse.redirect(settingsUrl);
  }

  const code = searchParams.get("code");
  const state = searchParams.get("state");

  if (!code || !state) {
    settingsUrl.searchParams.set("error", "Missing authorization code or state");
    return NextResponse.redirect(settingsUrl);
  }

  const cookieStore = await cookies();
  const storedState = cookieStore.get("mailmind_oauth_state")?.value;
  const storedVerifier = cookieStore.get("mailmind_oauth_verifier")?.value;

  // Clear verification cookies immediately
  cookieStore.delete("mailmind_oauth_state");
  cookieStore.delete("mailmind_oauth_verifier");

  if (!storedState || storedState !== state) {
    logger.warn("gmail.state_mismatch", { hasStoredState: !!storedState });
    settingsUrl.searchParams.set("error", "OAuth security validation failed (state mismatch). Please try again.");
    return NextResponse.redirect(settingsUrl);
  }

  if (!storedVerifier) {
    logger.warn("gmail.missing_verifier");
    settingsUrl.searchParams.set("error", "OAuth security validation failed (missing PKCE verifier).");
    return NextResponse.redirect(settingsUrl);
  }

  let sessionUser;
  try {
    sessionUser = await requireUser();
  } catch {
    const loginUrl = new URL("/login", req.nextUrl.origin);
    loginUrl.searchParams.set("error", "Session expired during account connection. Please log in again.");
    return NextResponse.redirect(loginUrl);
  }

  const { userId } = sessionUser;
  const redirectUri =
    process.env.GMAIL_REDIRECT_URI || `${req.nextUrl.origin}/api/accounts/gmail/callback`;
  const adapter = new GmailProviderAdapter({ redirectUri });

  try {
    // 1. Exchange code using PKCE verifier
    const tokens = await adapter.exchangeCode(code, storedVerifier);

    // 2. Fetch the connected mailbox email address
    const profile = await adapter.getProfile(tokens.accessToken);
    const normalizedEmail = profile.emailAddress.toLowerCase();

    // 3. Encrypt tokens using AES-256-GCM
    const encryptedCredentials = encryptCredentials(tokens);

    // 4. Upsert connected account record in MongoDB Atlas
    const { accounts } = await getCollections();
    const now = new Date();

    const result = await accounts.findOneAndUpdate(
      scoped(userId, { provider: "gmail", emailAddress: normalizedEmail }),
      {
        $set: {
          encryptedCredentials,
          scopes: tokens.scope,
          status: "connected",
          syncEnabled: true,
          lastError: null,
          updatedAt: now,
        },
        $setOnInsert: {
          userId,
          provider: "gmail",
          emailAddress: normalizedEmail,
          authType: "oauth",
          lastSyncAt: null,
          createdAt: now,
        },
      },
      { upsert: true, returnDocument: "after" }
    );

    const accountId = result?._id?.toString();

    // 5. Trigger initial email synchronization in the background via Inngest
    if (accountId) {
      try {
        await inngest.send({
          name: "email/sync.initial",
          data: { accountId, userId: userId.toString() },
        });
      } catch (inngestErr) {
        logger.warn("gmail.inngest_trigger_failed", { accountId, err: inngestErr });
      }
    }

    await logAuditEvent(userId, "gmail.account_connected", accountId ?? "gmail");

    logger.info("gmail.account_connected_successfully", {
      userId: userId.toString(),
      accountId,
    });

    settingsUrl.searchParams.set("account_connected", "gmail");
    settingsUrl.searchParams.set("email", normalizedEmail);
    return NextResponse.redirect(settingsUrl);
  } catch (err: any) {
    logger.error("gmail.connection_failed", { err });
    const message = err instanceof AppError ? err.message : "Failed to connect Gmail account";
    settingsUrl.searchParams.set("error", message);
    return NextResponse.redirect(settingsUrl);
  }
}

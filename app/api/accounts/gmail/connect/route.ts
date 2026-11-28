import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { apiHandler } from "@/lib/api";
import { requireUser } from "@/lib/auth/session";
import { GmailProviderAdapter, generateOAuthState, generatePKCE } from "@/lib/providers/gmail";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { logAuditEvent } from "@/lib/security/audit";

export const dynamic = "force-dynamic";

/**
 * Initiates the Gmail OAuth 2.0 connection flow with PKCE and state protection.
 * Sets secure HTTP-only cookies for verification during the callback.
 */
async function initiateGmailOAuth(req: Request) {
  const { userId } = await requireUser();
  enforceRateLimit(req, "gmail-connect", { userId: userId.toString(), limit: 10, windowMs: 60_000 });

  const state = generateOAuthState();
  const { verifier, challenge } = generatePKCE();

  const origin = new URL(req.url).origin;
  const redirectUri = process.env.GMAIL_REDIRECT_URI || `${origin}/api/accounts/gmail/callback`;
  const adapter = new GmailProviderAdapter({ redirectUri });
  const authUrl = await adapter.createAuthUrl(state, challenge);

  const cookieStore = await cookies();
  const isSecure = process.env.NODE_ENV === "production";

  cookieStore.set("mailmind_oauth_state", state, {
    httpOnly: true,
    secure: isSecure,
    sameSite: "lax",
    path: "/",
    maxAge: 10 * 60,
  });

  cookieStore.set("mailmind_oauth_verifier", verifier, {
    httpOnly: true,
    secure: isSecure,
    sameSite: "lax",
    path: "/",
    maxAge: 10 * 60,
  });

  await logAuditEvent(userId, "gmail.oauth_initiated", "connected_account");

  return { authUrl };
}

export const POST = apiHandler(async (req) => {
  const { authUrl } = await initiateGmailOAuth(req);
  return NextResponse.json({ authUrl });
});

export const GET = apiHandler(async (req) => {
  const { authUrl } = await initiateGmailOAuth(req);
  return NextResponse.redirect(authUrl);
});

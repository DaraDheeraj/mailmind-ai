import crypto from "crypto";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import type {
  EmailProviderAdapter,
  OAuthTokens,
  ProviderAccountProfile,
  ProviderMessageHeader,
  ProviderRawMessage,
} from "./types";

const GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
];

export interface PKCEPair {
  verifier: string;
  challenge: string;
}

export function generatePKCE(): PKCEPair {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function generateOAuthState(): string {
  return crypto.randomBytes(24).toString("base64url");
}

export class GmailProviderAdapter implements EmailProviderAdapter {
  readonly providerId = "gmail" as const;

  private clientId: string;
  private clientSecret: string;
  private redirectUri: string;

  constructor(options?: { clientId?: string; clientSecret?: string; redirectUri?: string }) {
    const env = getEnv();
    this.clientId = options?.clientId ?? env.AUTH_GOOGLE_ID;
    this.clientSecret = options?.clientSecret ?? env.AUTH_GOOGLE_SECRET;

    const baseUrl =
      process.env.AUTH_URL?.replace(/\/$/, "") ||
      (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");

    this.redirectUri =
      options?.redirectUri ??
      process.env.GMAIL_REDIRECT_URI ??
      `${baseUrl}/api/accounts/gmail/callback`;
  }

  async createAuthUrl(state: string, codeChallenge: string): Promise<string> {
    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
      response_type: "code",
      scope: GMAIL_SCOPES.join(" "),
      access_type: "offline",
      prompt: "consent", // Ensures Google returns a refresh_token
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    });

    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  async exchangeCode(code: string, codeVerifier: string): Promise<OAuthTokens> {
    try {
      const res = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: this.clientId,
          client_secret: this.clientSecret,
          code,
          grant_type: "authorization_code",
          redirect_uri: this.redirectUri,
          code_verifier: codeVerifier,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        logger.error("gmail.token_exchange_failed", { status: res.status, error: data.error });
        throw new AppError(
          res.status === 400 ? "BAD_REQUEST" : "SERVICE_UNAVAILABLE",
          data.error_description || data.error || "Failed to exchange authorization code with Google",
          res.status === 400 ? 400 : 502
        );
      }

      const expiresIn = typeof data.expires_in === "number" ? data.expires_in : 3600;
      const expiresAt = new Date(Date.now() + expiresIn * 1000);

      return {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt,
        tokenType: data.token_type ?? "Bearer",
        scope: typeof data.scope === "string" ? data.scope.split(" ") : GMAIL_SCOPES,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.error("gmail.token_exchange_network_error", { err });
      throw new AppError("SERVICE_UNAVAILABLE", "Network failure connecting to Google OAuth service", 502);
    }
  }

  async refreshTokens(refreshToken: string): Promise<OAuthTokens> {
    try {
      const res = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: this.clientId,
          client_secret: this.clientSecret,
          refresh_token: refreshToken,
          grant_type: "refresh_token",
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        logger.error("gmail.token_refresh_failed", { status: res.status, error: data.error });
        if (data.error === "invalid_grant") {
          throw new AppError(
            "UNAUTHORIZED",
            "Gmail access has expired or was revoked. Please reconnect your account.",
            401
          );
        }
        throw new AppError(
          "SERVICE_UNAVAILABLE",
          data.error_description || "Failed to refresh Google access token",
          502
        );
      }

      const expiresIn = typeof data.expires_in === "number" ? data.expires_in : 3600;
      const expiresAt = new Date(Date.now() + expiresIn * 1000);

      return {
        accessToken: data.access_token,
        refreshToken: data.refresh_token || refreshToken, // Google may not send a new refresh token
        expiresAt,
        tokenType: data.token_type ?? "Bearer",
        scope: typeof data.scope === "string" ? data.scope.split(" ") : GMAIL_SCOPES,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.error("gmail.token_refresh_network_error", { err });
      throw new AppError("SERVICE_UNAVAILABLE", "Network failure connecting to Google OAuth refresh", 502);
    }
  }

  async getProfile(accessToken: string): Promise<ProviderAccountProfile> {
    try {
      const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          throw new AppError("UNAUTHORIZED", "Google token is invalid or expired", 401);
        }
        logger.error("gmail.profile_fetch_failed", { status: res.status });
        throw new AppError("SERVICE_UNAVAILABLE", "Failed to fetch Gmail profile", 502);
      }

      return {
        emailAddress: data.emailAddress,
        name: null,
        picture: null,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError("SERVICE_UNAVAILABLE", "Unable to reach Gmail API to retrieve profile", 502);
    }
  }

  async revokeToken(token: string): Promise<boolean> {
    try {
      const res = await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async listMessageIds(
    accessToken: string,
    options?: { pageToken?: string; maxResults?: number; query?: string }
  ): Promise<{ messageIds: string[]; nextPageToken?: string; resultSizeEstimate?: number }> {
    const params = new URLSearchParams({
      maxResults: String(options?.maxResults ?? 50),
    });
    if (options?.pageToken) params.set("pageToken", options.pageToken);
    if (options?.query) params.set("q", options.query);

    const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!res.ok) {
      if (res.status === 401) throw new AppError("UNAUTHORIZED", "Unauthorized Gmail access", 401);
      if (res.status === 429) throw new AppError("RATE_LIMITED", "Gmail rate limit reached", 429);
      throw new AppError("SERVICE_UNAVAILABLE", "Failed to retrieve messages from Gmail", 502);
    }

    const data = await res.json();
    const messageIds = Array.isArray(data.messages) ? data.messages.map((m: { id: string }) => m.id) : [];

    return {
      messageIds,
      nextPageToken: data.nextPageToken,
      resultSizeEstimate: data.resultSizeEstimate,
    };
  }

  async fetchMessage(accessToken: string, messageId: string): Promise<ProviderRawMessage> {
    const res = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}?format=full`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    if (!res.ok) {
      if (res.status === 401) throw new AppError("UNAUTHORIZED", "Unauthorized Gmail access", 401);
      if (res.status === 404) throw new AppError("NOT_FOUND", "Message not found on Gmail", 404);
      throw new AppError("SERVICE_UNAVAILABLE", "Failed to fetch message details from Gmail", 502);
    }

    const data = await res.json();

    const headers: ProviderMessageHeader[] = (data.payload?.headers || []).map(
      (h: { name: string; value: string }) => ({
        name: h.name,
        value: h.value,
      })
    );

    let bodyText = "";
    let bodyHtml = "";
    let hasAttachments = false;

    // Helper to recursively parse multipart MIME bodies
    const extractParts = (part: any) => {
      if (!part) return;
      if (part.filename && part.filename.length > 0) {
        hasAttachments = true;
      }
      if (part.mimeType === "text/plain" && part.body?.data) {
        bodyText += Buffer.from(part.body.data, "base64url").toString("utf-8");
      } else if (part.mimeType === "text/html" && part.body?.data) {
        bodyHtml += Buffer.from(part.body.data, "base64url").toString("utf-8");
      }
      if (Array.isArray(part.parts)) {
        for (const subPart of part.parts) extractParts(subPart);
      }
    };

    if (data.payload) {
      extractParts(data.payload);
      if (!bodyText && data.snippet) {
        bodyText = data.snippet;
      }
    }

    return {
      id: data.id,
      threadId: data.threadId ?? null,
      historyId: data.historyId,
      internalDate: data.internalDate,
      labelIds: data.labelIds || [],
      snippet: data.snippet || "",
      headers,
      bodyText,
      bodyHtml,
      hasAttachments,
    };
  }
}

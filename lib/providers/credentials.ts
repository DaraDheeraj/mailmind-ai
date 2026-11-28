import { ObjectId } from "mongodb";
import { AppError, notFound } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { decryptSecret, encryptSecret } from "@/lib/utils/crypto";
import { getCollections, scoped } from "@/lib/db/collections";
import type { ConnectedAccountDoc } from "@/types/models";
import type { OAuthTokens, StoredCredentials } from "./types";
import { GmailProviderAdapter } from "./gmail";

export function encryptCredentials(tokens: OAuthTokens): string {
  const payload: StoredCredentials = {
    tokens,
    updatedAt: new Date().toISOString(),
  };
  return encryptSecret(JSON.stringify(payload));
}

export function decryptCredentials(ciphertext: string): StoredCredentials {
  const raw = decryptSecret(ciphertext);
  const parsed = JSON.parse(raw) as StoredCredentials;
  parsed.tokens.expiresAt = new Date(parsed.tokens.expiresAt);
  return parsed;
}

/**
 * Returns a valid access token for the given connected account.
 * Automatically refreshes expired tokens and saves the updated credentials to MongoDB.
 */
export async function getFreshAccessToken(account: ConnectedAccountDoc): Promise<string> {
  if (account.status === "disconnected") {
    throw new AppError("BAD_REQUEST", "Account is disconnected", 400);
  }

  let creds: StoredCredentials;
  try {
    creds = decryptCredentials(account.encryptedCredentials);
  } catch (err) {
    logger.error("credentials.decrypt_failed", { accountId: account._id.toString() });
    throw new AppError("INTERNAL", "Failed to decrypt account credentials", 500);
  }

  const { tokens } = creds;
  const now = Date.now();
  // Refresh if token expires in less than 5 minutes
  const isExpired = tokens.expiresAt.getTime() - now < 5 * 60 * 1000;

  if (!isExpired) {
    return tokens.accessToken;
  }

  if (!tokens.refreshToken) {
    const { accounts } = await getCollections();
    await accounts.updateOne(
      scoped(account.userId, { _id: account._id }),
      { $set: { status: "needs_reauth", lastError: "No refresh token available", updatedAt: new Date() } }
    );
    throw new AppError("UNAUTHORIZED", "No refresh token available. Please reconnect your account.", 401);
  }

  logger.info("credentials.refreshing_token", { accountId: account._id.toString(), provider: account.provider });

  if (account.provider === "gmail") {
    const adapter = new GmailProviderAdapter();
    try {
      const refreshed = await adapter.refreshTokens(tokens.refreshToken);
      const encrypted = encryptCredentials(refreshed);

      const { accounts } = await getCollections();
      await accounts.updateOne(
        scoped(account.userId, { _id: account._id }),
        {
          $set: {
            encryptedCredentials: encrypted,
            status: "connected",
            lastError: null,
            updatedAt: new Date(),
          },
        }
      );

      return refreshed.accessToken;
    } catch (err) {
      const { accounts } = await getCollections();
      const isReauth = err instanceof AppError && err.code === "UNAUTHORIZED";
      await accounts.updateOne(
        scoped(account.userId, { _id: account._id }),
        {
          $set: {
            status: isReauth ? "needs_reauth" : "error",
            lastError: err instanceof Error ? err.message : "Token refresh failed",
            updatedAt: new Date(),
          },
        }
      );
      throw err;
    }
  }

  throw new AppError("SERVICE_UNAVAILABLE", `Provider '${account.provider}' refresh not implemented`, 501);
}

/**
 * Revokes provider tokens with the remote authority and marks the account disconnected.
 */
export async function revokeAndDisconnectAccount(accountId: ObjectId, userId: ObjectId): Promise<void> {
  const { accounts } = await getCollections();
  const account = await accounts.findOne(scoped(userId, { _id: accountId }));
  if (!account) {
    throw notFound("Account not found");
  }

  try {
    const creds = decryptCredentials(account.encryptedCredentials);
    if (account.provider === "gmail") {
      const adapter = new GmailProviderAdapter();
      if (creds.tokens.refreshToken) {
        await adapter.revokeToken(creds.tokens.refreshToken);
      } else if (creds.tokens.accessToken) {
        await adapter.revokeToken(creds.tokens.accessToken);
      }
    }
  } catch (err) {
    logger.warn("account.revoke_remote_warning", { err });
  }

  // Update account status to disconnected, wipe stored credentials, and disable sync
  await accounts.updateOne(
    scoped(userId, { _id: accountId }),
    {
      $set: {
        status: "disconnected",
        encryptedCredentials: "",
        syncEnabled: false,
        lastError: null,
        updatedAt: new Date(),
      },
    }
  );

  logger.info("account.disconnected", { accountId: accountId.toString(), userId: userId.toString() });
}

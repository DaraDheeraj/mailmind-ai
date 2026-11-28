import type { ObjectId } from "mongodb";
import type { ProviderId } from "@/constants";

export interface OAuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt: Date;
  tokenType: string;
  scope: string[];
}

export interface StoredCredentials {
  tokens: OAuthTokens;
  updatedAt: string;
}

export interface ProviderAccountProfile {
  emailAddress: string;
  name: string | null;
  picture: string | null;
}

export interface ProviderMessageHeader {
  name: string;
  value: string;
}

export interface ProviderRawMessage {
  id: string;
  threadId: string | null;
  historyId?: string;
  internalDate: string;
  labelIds: string[];
  snippet: string;
  headers: ProviderMessageHeader[];
  bodyHtml?: string;
  bodyText?: string;
  hasAttachments: boolean;
}

export interface EmailProviderAdapter {
  readonly providerId: ProviderId;

  /** Create authorization URL with PKCE and state */
  createAuthUrl(state: string, codeChallenge: string): Promise<string>;

  /** Exchange authorization code for tokens */
  exchangeCode(code: string, codeVerifier: string): Promise<OAuthTokens>;

  /** Refresh an expired access token */
  refreshTokens(refreshToken: string): Promise<OAuthTokens>;

  /** Fetch basic profile info (email address) using access token */
  getProfile(accessToken: string): Promise<ProviderAccountProfile>;

  /** Revoke tokens upon account disconnection */
  revokeToken(token: string): Promise<boolean>;

  /** Fetch paginated message IDs */
  listMessageIds(
    accessToken: string,
    options?: { pageToken?: string; maxResults?: number; query?: string }
  ): Promise<{ messageIds: string[]; nextPageToken?: string; resultSizeEstimate?: number }>;

  /** Fetch full message details */
  fetchMessage(accessToken: string, messageId: string): Promise<ProviderRawMessage>;
}

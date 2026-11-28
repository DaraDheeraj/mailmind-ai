import { beforeEach, describe, expect, it } from "vitest";
import crypto from "crypto";
import { generateOAuthState, generatePKCE, GmailProviderAdapter } from "@/lib/providers/gmail";
import { decryptCredentials, encryptCredentials } from "@/lib/providers/credentials";
import type { OAuthTokens } from "@/lib/providers/types";

describe("Phase 2 — Providers & Cryptography", () => {
  beforeEach(() => {
    process.env.MONGODB_URI = "mongodb+srv://u:p@cluster.mongodb.net/";
    process.env.AUTH_SECRET = "x".repeat(32);
    process.env.AUTH_GOOGLE_ID = "mock-google-client-id";
    process.env.AUTH_GOOGLE_SECRET = "mock-google-client-secret";
    process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  });

  it("generates valid PKCE pair with SHA-256 challenge", () => {
    const { verifier, challenge } = generatePKCE();
    expect(verifier).toBeDefined();
    expect(challenge).toBeDefined();
    expect(verifier).not.toBe(challenge);
    // Verifier is 32 random bytes in base64url -> 43 characters
    expect(verifier.length).toBe(43);
    // Expected SHA-256 hash match
    const computedChallenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    expect(challenge).toBe(computedChallenge);
  });

  it("generates distinct OAuth states", () => {
    const state1 = generateOAuthState();
    const state2 = generateOAuthState();
    expect(state1).not.toBe(state2);
    expect(state1.length).toBeGreaterThanOrEqual(30);
  });

  it("encrypts and decrypts OAuth credentials round-trip", () => {
    const expiresAt = new Date(Date.now() + 3600 * 1000);
    const tokens: OAuthTokens = {
      accessToken: "ya29.mock_access_token_12345",
      refreshToken: "1//mock_refresh_token_67890",
      expiresAt,
      tokenType: "Bearer",
      scope: ["https://www.googleapis.com/auth/gmail.readonly"],
    };

    const ciphertext = encryptCredentials(tokens);
    expect(ciphertext).toBeDefined();
    expect(ciphertext).not.toContain("ya29.mock_access_token_12345");
    expect(ciphertext.startsWith("v1.")).toBe(true);

    const decrypted = decryptCredentials(ciphertext);
    expect(decrypted.tokens.accessToken).toBe(tokens.accessToken);
    expect(decrypted.tokens.refreshToken).toBe(tokens.refreshToken);
    expect(decrypted.tokens.tokenType).toBe("Bearer");
    expect(decrypted.tokens.expiresAt.getTime()).toBe(expiresAt.getTime());
    expect(decrypted.tokens.scope).toEqual(tokens.scope);
  });

  it("generates Gmail authorization URL with PKCE and minimum read scope", async () => {
    const adapter = new GmailProviderAdapter();
    const state = "test-state-nonce";
    const challenge = "test-code-challenge";

    const authUrl = await adapter.createAuthUrl(state, challenge);
    expect(authUrl).toContain("https://accounts.google.com/o/oauth2/v2/auth");
    expect(authUrl).toContain("client_id=mock-google-client-id");
    expect(authUrl).toContain("code_challenge=test-code-challenge");
    expect(authUrl).toContain("code_challenge_method=S256");
    expect(authUrl).toContain("state=test-state-nonce");
    expect(authUrl).toContain("access_type=offline");
    expect(authUrl).toContain("prompt=consent");
    expect(authUrl).toContain("gmail.readonly");
  });
});

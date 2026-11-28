import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { decryptSecret, encryptSecret } from "@/lib/utils/crypto";

const key = randomBytes(32);

describe("AES-256-GCM secrets", () => {
  it("round-trips and never contains plaintext", () => {
    const enc = encryptSecret("refresh-token-123", key);
    expect(enc.startsWith("v1.")).toBe(true);
    expect(enc).not.toContain("refresh-token-123");
    expect(decryptSecret(enc, key)).toBe("refresh-token-123");
  });
  it("uses a fresh IV per encryption", () => {
    expect(encryptSecret("a", key)).not.toBe(encryptSecret("a", key));
  });
  it("fails on tampering or wrong key", () => {
    const enc = encryptSecret("secret", key);
    const parts = enc.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decryptSecret(parts.join("."), key)).toThrow();
    expect(() => decryptSecret(enc, randomBytes(32))).toThrow();
    expect(() => decryptSecret("garbage", key)).toThrow();
  });
  it("rejects keys that are not 32 bytes", () => {
    expect(() => encryptSecret("x", randomBytes(16))).toThrow();
  });
});

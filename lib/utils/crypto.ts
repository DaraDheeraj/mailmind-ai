import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { getEnv } from "@/lib/env";

/**
 * AES-256-GCM encryption for provider tokens / IMAP app passwords.
 * Format: v1.<iv>.<authTag>.<ciphertext>  (base64url parts)
 * Key: TOKEN_ENCRYPTION_KEY (kept outside the database).
 */
const VERSION = "v1";

function keyFrom(key?: Buffer): Buffer {
  const k = key ?? Buffer.from(getEnv().TOKEN_ENCRYPTION_KEY, "base64");
  if (k.length !== 32) throw new Error("Encryption key must be 32 bytes");
  return k;
}

export function encryptSecret(plaintext: string, key?: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(key), iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
}

export function decryptSecret(payload: string, key?: Buffer): string {
  const [version, iv, tag, ct] = payload.split(".");
  if (version !== VERSION || !iv || !tag || !ct) throw new Error("Unsupported ciphertext format");
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(key), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
}

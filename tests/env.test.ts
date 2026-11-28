import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { EnvValidationError, parseEnv } from "@/lib/env";

const valid = () => ({
  MONGODB_URI: "mongodb+srv://u:p@cluster.mongodb.net/",
  AUTH_SECRET: "x".repeat(32),
  AUTH_GOOGLE_ID: "id",
  AUTH_GOOGLE_SECRET: "secret",
  TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
});

describe("parseEnv", () => {
  it("accepts a valid config and applies defaults", () => {
    const env = parseEnv(valid());
    expect(env.MONGODB_DB).toBe("mailmind");
    expect(env.LOG_LEVEL).toBe("info");
  });
  it("lists every missing variable", () => {
    expect(() => parseEnv({})).toThrow(EnvValidationError);
    try { parseEnv({}); } catch (e) {
      const issues = (e as EnvValidationError).issues.join("\n");
      for (const k of ["MONGODB_URI", "AUTH_SECRET", "AUTH_GOOGLE_ID", "AUTH_GOOGLE_SECRET", "TOKEN_ENCRYPTION_KEY"]) expect(issues).toContain(k);
    }
  });
  it("rejects a short AUTH_SECRET, bad Mongo URI and wrong-length key", () => {
    expect(() => parseEnv({ ...valid(), AUTH_SECRET: "short" })).toThrow();
    expect(() => parseEnv({ ...valid(), MONGODB_URI: "http://nope" })).toThrow();
    expect(() => parseEnv({ ...valid(), TOKEN_ENCRYPTION_KEY: randomBytes(16).toString("base64") })).toThrow();
  });
});

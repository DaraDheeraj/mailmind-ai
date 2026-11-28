import { describe, expect, it } from "vitest";
import { redact } from "@/lib/logger";

describe("log redaction", () => {
  it("redacts credentials and email content, keeps harmless fields", () => {
    const out = redact({
      accessToken: "abc", password: "p", authorization: "Bearer x", bodyText: "private mail", subject: "Salary", userId: "u1",
      nested: { refresh_token: "r", ok: 1 },
    }) as Record<string, unknown>;
    expect(out).toMatchObject({ accessToken: "[redacted]", password: "[redacted]", authorization: "[redacted]", bodyText: "[redacted]", subject: "[redacted]", userId: "u1" });
    expect(out.nested).toEqual({ refresh_token: "[redacted]", ok: 1 });
  });
  it("serialises errors without stack traces", () => {
    expect(redact(new Error("boom"))).toEqual({ name: "Error", message: "boom" });
  });
});

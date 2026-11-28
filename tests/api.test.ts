import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { NextResponse } from "next/server";
import { apiHandler } from "@/lib/api";
import { forbidden, unauthorized } from "@/lib/errors";

const req = new Request("http://localhost/api/x");

describe("apiHandler", () => {
  it("passes through success and adds a request id", async () => {
    const res = await apiHandler(async () => NextResponse.json({ ok: true }))(req, {});
    expect(res.status).toBe(200);
    expect(res.headers.get("x-request-id")).toBeTruthy();
  });
  it("maps AppError to the standard error body", async () => {
    const res = await apiHandler(async () => { throw unauthorized(); })(req, {});
    const body = await res.json();
    expect(res.status).toBe(401);
    expect(body.error).toMatchObject({ code: "UNAUTHORIZED" });
    expect(body.error.requestId).toBe(res.headers.get("x-request-id"));
    expect((await apiHandler(async () => { throw forbidden(); })(req, {})).status).toBe(403);
  });
  it("maps Zod failures to 400 with field details", async () => {
    const res = await apiHandler(async () => { z.object({ n: z.number() }).parse({ n: "x" }); return NextResponse.json({}); })(req, {});
    const body = await res.json();
    expect(res.status).toBe(400);
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.details[0].path).toBe("n");
  });
  it("hides internal error details from clients", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await apiHandler(async () => { throw new Error("mongodb://user:pass@host exploded"); })(req, {});
    const text = JSON.stringify(await res.json());
    expect(res.status).toBe(500);
    expect(text).not.toContain("pass@host");
    spy.mockRestore();
  });
});

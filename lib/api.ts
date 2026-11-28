import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AppError, forbidden } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { recordTiming } from "@/lib/perf/metrics";

export interface ApiErrorBody {
  error: { code: string; message: string; requestId: string; details?: unknown };
}

type Handler<C> = (req: Request, ctx: C) => Promise<Response> | Response;

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Verifies same-origin for browser state-changing requests when an Origin header is supplied.
 */
export function verifySameOrigin(req: Request): void {
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) return;
  const origin = req.headers.get("origin");
  if (!origin) return;

  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    throw forbidden("Invalid request origin");
  }

  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim().toLowerCase();
  const hostHeader = req.headers.get("host")?.trim().toLowerCase();
  const urlHost = new URL(req.url).host.toLowerCase();
  const expectedHost = forwardedHost || hostHeader || urlHost;

  if (originHost !== expectedHost) {
    throw forbidden("Cross-origin request blocked");
  }
}

/**
 * Wraps a Route Handler: verifies CSRF same-origin on mutations, tracks execution timing,
 * logs slow-request bottlenecks, and maps thrown errors to standardized JSON responses.
 */
export function apiHandler<C = unknown>(handler: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    const requestId = crypto.randomUUID();
    const pathname = new URL(req.url).pathname;
    const start = performance.now();

    try {
      verifySameOrigin(req);
      const res = await handler(req, ctx);
      const durationMs = Math.round((performance.now() - start) * 100) / 100;
      recordTiming(`api:${req.method}:${pathname}`, durationMs, 500, { requestId });
      res.headers.set("x-request-id", requestId);
      res.headers.set("x-response-time-ms", String(durationMs));
      return res;
    } catch (err) {
      const durationMs = Math.round((performance.now() - start) * 100) / 100;
      recordTiming(`api:${req.method}:${pathname}`, durationMs, 500, { requestId });
      const errRes = errorResponse(err, requestId, pathname);
      errRes.headers.set("x-response-time-ms", String(durationMs));
      return errRes;
    }
  };
}

export function errorResponse(err: unknown, requestId: string, path?: string): NextResponse<ApiErrorBody> {
  let status = 500;
  let code = "INTERNAL";
  let message = "Something went wrong";
  let details: unknown;

  if (err instanceof ZodError) {
    status = 400;
    code = "VALIDATION_ERROR";
    message = "Invalid request";
    details = err.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
  } else if (err instanceof AppError) {
    status = err.status;
    code = err.code;
    message = err.message;
    details = err.details;
  }

  if (status >= 500) logger.error("api.error", { requestId, path, err });
  else logger.warn("api.client_error", { requestId, path, code });

  const headers: Record<string, string> = {
    "x-request-id": requestId,
    "x-content-type-options": "nosniff",
  };
  if (status === 429 && details && typeof details === "object" && "retryAfterSec" in details) {
    headers["retry-after"] = String((details as { retryAfterSec: number }).retryAfterSec);
  }

  const body: ApiErrorBody = { error: { code, message, requestId, ...(details !== undefined ? { details } : {}) } };
  return NextResponse.json(body, { status, headers });
}

export type ErrorCode =
  | "BAD_REQUEST"
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "SERVICE_UNAVAILABLE"
  | "INTERNAL";

export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly status: number,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const badRequest = (message = "Bad request", details?: unknown) => new AppError("BAD_REQUEST", message, 400, details);
export const unauthorized = (message = "Authentication required") => new AppError("UNAUTHORIZED", message, 401);
export const forbidden = (message = "Forbidden") => new AppError("FORBIDDEN", message, 403);
export const notFound = (message = "Not found") => new AppError("NOT_FOUND", message, 404);
export const conflict = (message = "Conflict") => new AppError("CONFLICT", message, 409);
export const rateLimited = (message = "Too many requests", details?: unknown) => new AppError("RATE_LIMITED", message, 429, details);
export const unavailable = (message = "Service temporarily unavailable") => new AppError("SERVICE_UNAVAILABLE", message, 503);

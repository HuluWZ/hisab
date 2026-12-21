import { ZodError } from "zod";

/** `expected` errors are the caller's to fix and safe to show; anything else is logged and hidden behind a generic message. */
export class AppError extends Error {
  constructor(message: string, readonly status = 500, readonly expected = false) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError { constructor(message: string) { super(message, 400, true); } }
export class AuthError extends AppError { constructor(message = "Not signed in.") { super(message, 401, true); } }
export class ForbiddenError extends AppError { constructor(action: string) { super(`Your role cannot ${action}.`, 403, true); } }
export class NotFoundError extends AppError { constructor(what: string) { super(`${what} not found.`, 404, true); } }
export class ConflictError extends AppError { constructor(message: string) { super(message, 409, true); } }
export class TooManyRequestsError extends AppError { constructor(message: string) { super(message, 429, true); } }
export class ExternalServiceError extends AppError { constructor(service: string, detail: string) { super(`${service}: ${detail}`, 502); } }
export class ConfigError extends AppError {}

export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  if (e instanceof ZodError) return new ValidationError(e.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "));
  return new AppError(e instanceof Error ? e.message : String(e));
}

export const userMessage = (e: unknown): string => {
  const err = toAppError(e);
  return err.expected ? err.message : "Something went wrong on my side. Please try again in a moment.";
};

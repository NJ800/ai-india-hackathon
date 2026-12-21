import type { z } from "zod";

/** Validate input with zod; failures become VALIDATION_ERROR with per-field issues. */
export function parseOrThrow<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) {
    throw new AppError("VALIDATION_ERROR", "Invalid input", 400, {
      issues: r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  return r.data;
}

/**
 * Structured, client-safe error. `code` is a stable UPPER_SNAKE identifier that
 * REST and MCP both return as `{ code, message, details }`. Messages must never
 * contain secrets (tokens, passwords, hashes).
 */
export class AppError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "AppError";
  }

  toJSON() {
    return { code: this.code, message: this.message, details: this.details };
  }
}

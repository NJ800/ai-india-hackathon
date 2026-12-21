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

import "server-only";

type PgError = { code?: string; message: string; details?: string | null; hint?: string | null };

/** Codes our own database functions raise on purpose; their messages are written for staff. */
const EXPECTED = new Set(["42501", "22023", "P0002"]);

/**
 * Turn a database / API error into a sentence that can be shown to staff. Messages raised by our
 * own functions pass through; anything unexpected is logged and replaced by a generic line so
 * internals never leak into the UI.
 */
export function describeError(error: PgError, context: string): string {
  if (error.code && EXPECTED.has(error.code)) return error.message;
  if (error.code === "23503") return "That refers to something that no longer exists. Refresh and try again.";
  if (error.code === "23505") return "That already exists.";
  if (error.code === "23514") return "One of the values is not allowed. Check the form and try again.";
  console.error(`[${context}]`, error.code, error.message, error.details ?? "");
  return "Something went wrong while saving. Nothing was changed; please try again.";
}

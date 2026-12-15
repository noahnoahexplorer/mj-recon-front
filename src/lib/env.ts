/**
 * Environment access in one place. Public values are inlined by Next.js at build time, so they must
 * be read as literal `process.env.NEXT_PUBLIC_*` expressions.
 */

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

export const APP_NAME = "MJ Desk";
export const APP_TAGLINE = "Appointments and DO reconciliation";

/**
 * Clinic-local time zone. Dates in this app are calendar days in this zone, never UTC instants.
 * Public on purpose: the server and the browser must format times identically.
 */
export const APP_TIMEZONE = process.env.NEXT_PUBLIC_APP_TIMEZONE || "Asia/Kuala_Lumpur";

/** Server-only settings. Never import the result into a Client Component. */
export function serverEnv() {
  return {
    supabaseSecretKey: process.env.SUPABASE_SECRET_KEY ?? "",
    anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? "",
    /** Questions (multi-step tool use) and recon name matching. */
    claudeModel: process.env.CLAUDE_MODEL || "claude-sonnet-5-5",
    /**
     * Reading typed bookings and corrections. Haiku at medium effort matched Sonnet on the booking
     * test set (2026-12-06); at low effort it misread "today" as no date, so keep medium.
     */
    claudeModelParse: process.env.CLAUDE_MODEL_PARSE || "claude-haiku-5-5",
    claudeEffortParse: process.env.CLAUDE_EFFORT_PARSE || "medium",
    claudeEffortAsk: process.env.CLAUDE_EFFORT_ASK || "medium",
    claudeFallbacks: !["0", "false", "no"].includes((process.env.CLAUDE_FALLBACKS ?? "1").toLowerCase()),
    setupCode: process.env.SETUP_CODE ?? "",
  };
}

/**
 * Two purpose-built experiences of the same app:
 * - "mobile": chat-first. The AI agent is the home screen; schedule and recon are tabs.
 * - "desktop": the full workspace with the sidebar, boards and tables.
 *
 * The mode is a choice, not a breakpoint. A phone starts in mobile and a computer in desktop, and
 * either can switch with the toggle (a computer shows the mobile app in a phone-sized frame).
 */
export type ViewMode = "mobile" | "desktop";

/** The mode the person picked with the toggle. Kept for a year. */
export const VIEW_COOKIE = "mj_view";
/** The mode measured by the browser for a narrow window, when nothing was picked. Session only. */
export const VIEW_AUTO_COOKIE = "mj_view_auto";

/** Below this window width a computer is treated like a phone (unless a mode was picked). */
export const NARROW_QUERY = "(max-width: 760px)";

export function isViewMode(value: unknown): value is ViewMode {
  return value === "mobile" || value === "desktop";
}

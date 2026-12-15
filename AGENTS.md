<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## MJ Desk: project rules

Read `README.md` first. The rules below are the ones that are easy to break by accident.

- **Writes go through database functions only.** Tables are read-only for signed-in staff (RLS + grants). Every write is a `SECURITY DEFINER` function in `supabase/migrations/` that checks the role and writes the audit row in the same transaction. To add a write: add a function there, never a table grant or an RLS write policy.
- **The full NRIC never leaves the database for API roles.** `appointments.nric` is not granted; clients get `nric_masked`. Do not `select *` on `appointments` (it fails by design): use `APPT_COLUMNS` in `src/features/appointments/queries.ts`.
- **Claude is the only reader of typed messages.** No rule-based fallback: if Claude fails, say so and save nothing. Redact with `src/lib/ai/redact.ts` before any text is sent. A person confirms every AI result before it is saved, and AI-originated writes pass `via: "ai"`. The assistant is called "MJ AI" in the interface; "Claude" appears only where the model itself is meant.
- **Never trust the model for what the recon or a patient's identity depends on.** Things already guarded in `src/features/intake/intake.ts`, keep them: a date counts only when the model says the message stated it (`date_stated`), a DO number in the Package line is always recorded, and a correction is matched back to its draft by customer, never by position (an NRIC must not move to another person).
- **`src/lib/engine/` is a verified port of the Telegram bot's Python engine.** The recon must stay deterministic. Change it only together with its tests (`npm test`); `tests/engine/parity.test.ts` compares against the Python reference when `catalog/*.xlsx` and `.parity/reference.json` exist.
- **Recon output is flat and plain**: one row per appointment treatment or DO line, appointment on the left, DO listing on the right, a Result and a Remark. This is about the report (the table and the Excel), not the product's look: no summary sheets or extra breakdowns in the report unless asked.
- **The product is AI-first and must look it.** MJ AI (`src/features/agent/`) is the home screen and the way to do everything: one conversation shared by the desktop home, the dock beside any page and the phone's chat tab. New capability goes into the agent first (a message type in `agent/types.ts`, a block in `agent/components/blocks.tsx`), then into a page. The design system is in `src/app/globals.css` (read its header): aurora canvas, glass surfaces, the orb, the display serif for greetings and page titles only, the AI gradient for AI and nothing else. Plain admin-panel styling was rejected by the owner.
- **Two modes, chosen, not breakpoints.** `mobile` (chat-first, in `MobileShell`) and `desktop` (`DesktopShell`) come from `getViewState()` (`src/features/view/`): the toggle's cookie, else a narrow window, else the device. Pages branch on `getViewMode()` on the server and render a purpose-built view (`ScheduleMobile`, `ReconMobile`). Style shared components with the `mobile:` / `desktop:` variants, never with screen-width breakpoints. Anything that pops up must mount through `usePortalContainer()` (the ui components already do), so it opens inside the phone preview.
- **Rooms are data, never code.** The room list, each room's pax and the room rules live in the database (Settings > Rooms): no room name, count or pax in the source. A booking keeps its room as text and the `appointments_room_link` trigger links it to the list, so send the room's name and never write `room_id` yourself. The two rules (one group per room at a time, no more people than the pax) are enforced by `app_private.check_room` on every app and MJ AI write, and drawn by `src/features/rooms/occupancy.ts`: change the two together, with `tests/rooms/occupancy.test.ts`. The sheet import is deliberately not refused; the room board shows what it broke.
- **The schedule stays simple: a clock, a tick, one small panel.** The owner rejected a board with progress strips, status groups and a close-the-day dialog as overengineered. Wherever bookings are listed, the quick actions are the ones in `src/features/appointments/components/quick-controls.tsx` (`DoneTick`, `StatusMenu`, `RemarkCell`, `QuickPanel`): reuse them, do not add new per-screen status flows. Anything more goes in the full booking.
- **Appointments open in one place**: `useApptSheet().open(appointmentOrId)`. Do not add another drawer.
- **Pages are static shells with streamed data** (`cacheComponents`). Anything that reads the session or the database sits inside `<Suspense>`; `createClient()` in `src/lib/supabase/server.ts` already marks the work as request-time.
- **Dates are ISO strings in the clinic time zone** (`src/lib/dates.ts`), never `Date` objects passed around.
- **Edit source files with the editor tools, not shell round-trips.** Windows PowerShell's `Get-Content | Set-Content` re-encodes UTF-8 and corrupts characters such as "…" and "·".
- **Patient data stays out of git**: `catalog/*.xlsx`, `excel/`, `.parity/`, `.backups/` and `.env*` are ignored. Do not copy names, NRICs or member codes from them into code, prompts, UI examples, tests or docs: use invented ones. Checks that must name a real record go in `.parity/known-cases.json`.

# MJ Desk

An AI-first app for MJ clinic. Staff tell **MJ AI** what to book or change in plain words, see the day at a
glance, and reconcile every treatment done against CS's **DO listing** to catch treatments with no DO.

Three jobs, in order of how often they happen:

1. **Get bookings in with no friction.** Type or paste them the way they are written today; MJ AI drafts
   them, a person confirms.
2. **Know the day.** Every doctor's list, live.
3. **Catch the leak.** Every treatment checked against the DO listing; what does not tally is listed.

It is the web version of the Telegram bot in `D:\Projects\mj-recon-bot`: same product, same rules, same
treatment catalog. The matching engine is a line-by-line TypeScript port of the bot's Python engine.

**Status (2026-12-06):** deployed to the VPS at https://82-112-230-113.sslip.io (self-hosted Supabase,
data copied from the local database on 2026-12-06). Not yet handed to MJ staff. How it runs and how to
update it: `deploy/README.md`.

**Data (2026-12-15):** the local database **and the server** hold December 2026: the appointment sheet
(62 bookings, 1 to 26 Dec) and the DO listing of 1 to 5 Dec (46 lines in 34 DOs). The October sample was
removed from both. Dumps from just before: `.backups/` here (git-ignored) and
`/opt/mj-desk/backups/before-oct-cleanup-20261215.sql.gz` on the server (outside the 14-day rotation).
The server runs the build of 2026-12-15 (reads both DO listing layouts); the previous image is kept there
as `mj-desk:prev-20261206`. The mock-up bookings keyed in by hand while testing were removed from both
afterwards (the app's own delete, so they can be restored): each database now has the 62 sheet bookings
and nothing else live. The DO-number column and matching were added later the same day and deployed: the
server runs that second build, with the one before it kept as `mj-desk:prev-20261215`.

## Two modes

| | Mobile mode | Desktop view |
|---|---|---|
| Home | The chat with MJ AI | MJ AI in the middle, today's bookings and the recon numbers beside it |
| Then | Schedule (the full day), Recon (a card per row), More | Schedule boards, Appointments, the recon table, Catalog, Team, Activity, Settings |
| MJ AI | The first tab | The home page, and a panel that docks beside any page (`Ctrl K`) |

A phone opens in mobile mode and a computer in desktop view. The **Desktop | Mobile** switch (sidebar on
desktop, More on mobile) changes it and is remembered per device; on a computer, mobile mode is shown as a
phone, which is also the easiest way to demo it. The conversation survives the switch.

## What MJ AI does

One box for everything. Nothing is written until a person confirms.

| You say | It answers with |
|---|---|
| A booking, or a pasted list of them | Draft appointments to check, then **Save**. Say what to fix ("2: time 3pm") and the drafts update. |
| "Alice Tan no show today", "#123 cancelled" | The matching appointment and one button to confirm the status |
| "Move Alice Tan to 3pm tomorrow", "#123 add NAD" | The change, old next to new, and one button to apply it |
| A question ("who has no DO?", "what's on today?") | An answer from the data, with the appointments or recon numbers it used as a card you can tap |
| A room question ("which rooms are free at 2pm tomorrow?", "where can Alice Tan go?") | The rooms of that day from the same rules as the room board, with a card that opens it |
| A file (DO listing, appointment sheet, treatment list) | The import result and where to look next |

A booking with no date goes to the day shown in the composer ("Booking for Today"; the schedule sets it to
the day on screen) and is marked *assumed*.

## Run it

Needs Node 20+ and Docker Desktop (the local Supabase stack runs in Docker).

```bash
npm install
npm run db:start        # local Supabase: API :54321, database :54322, Studio :54323
cp .env.example .env.local   # then fill it in; `npm run db:status` prints the keys
npm run dev             # http://localhost:3000
```

First run: open `/setup`, enter the `SETUP_CODE` from `.env.local`, and create the admin account.
The page closes itself once an admin exists. Everyone else is added by an admin on the **Team** page;
nobody can register themselves. (Command line alternative: `npx tsx scripts/create-admin.ts <email> <password> "<name>"`.)

| Command | What it does |
|---|---|
| `npm run dev` / `npm run build` / `npm start` | Develop / build / run the production build |
| `npm test` | All tests (250; 206 of them the engine's, including parity with the Python bot) |
| `npm run typecheck` / `npm run lint` | Type check / lint |
| `npm run db:start` / `db:stop` / `db:status` | Local Supabase stack |
| `npm run db:reset` | Wipes the local database and re-applies `supabase/migrations/` |

## The screens

| Screen | What it is for |
|---|---|
| **Home** | MJ AI, with where things stand today. |
| **Schedule** | The day three ways (desktop), plus a week board. **By doctor**: a column per doctor like the sheet, on a clock, each booking a block at its time, with a **Now** line across. **By room**: the same day room by room (see "Rooms" below). **List**: one thin row per booking. Everywhere a booking has a circle: tick it and it is done, tick again to take it back. Click a booking on the timeline for the other statuses and its remark; in the list they are on the row. Mobile: the day as a list with the tick and the Now line, or **Rooms**. |
| **Appointments** | Search and filter any period, with the same tick, status menu and remark on each row; Excel export. |
| **Reconciliation** | Upload the DO listing (or drop the file anywhere). Rows to check, rows that tally and rows not checked, in the same flat layout as the Excel report. Open a row to record what happened. "Ask MJ AI" reads the period for you. |
| **Catalog** | Standard treatment names, DO product codes and the ways staff write them. |
| **Team / Activity / Settings** | Staff accounts and roles, the audit trail, doctor lists, rooms and recon rules. |

Roles are the bot's: `admin` (everything), `mj` (key in and manage appointments, import the sheet),
`cs` (upload the DO listing, record DO numbers and recon decisions), `viewer` (read only).

**Imports.** "Import a file" recognises the file by its content: the DO listing, the MJ appointment
sheet (.xlsx, one tab per day) or a treatment master. Re-sending the appointment sheet updates what changed
and never duplicates.

**The DO listing comes in two layouts**, both read by `src/lib/engine/do-parser.ts`:

| | Issue DO Listing (October sample) | DOListing (December 2026 onwards) |
|---|---|---|
| One row is | a bill line | a DO; its other products are on the rows below it |
| Columns | Document No., Member Code, Name, Trxn Date, Product Code, Product Name, QTY Delivered / Left, FOC ..., Delivery Status | DO No., Ref No, Buyer Code, Buyer Name, Product, QTY Issue, Trxn Date, Remark, Status, Printed |
| Product | code and name in two columns | one cell: "• HP1016 - ANTIOXIDANT IV" |
| Stored as | `doc_no` = the bill, no DO number | `doc_no` = Ref No (the bill), `do_no` = DO No., delivered = QTY Issue, nothing left |
| A line is identified by | bill + product | DO number + product |
| Recon matches by | customer + product + date | the DO number on the appointment first, then customer + product + date |

**The DO number is shown and matched on (2026-12-15).** The recon table, the row panel, the phone's cards
and the Excel report have a "DO No." column in front of "Document No." (the bill); it is empty for a
listing that has no DO numbers. When the DO number written on an appointment is a DO in the listing, that
DO is the match for its product: the name and the date window are not asked. A DO under another name is
still OK, and the remark says whose name it is under. If that DO has a related product instead, the row
is NOT TALLY ("Product differs"); if it has neither, the appointment goes on to the name matching as
before. One delivered unit still covers one visit. An appointment that names a DO or bill of its own is
not offered a line of a different DO as a "possible match".

In the per-DO layout a bill has one DO per visit, so a later upload replaces lines **per DO number**
(`import_do_listing`), never per bill. "Remark" is not read: CS pastes bookings into it, NRIC and phone
included. A product with QTY Issue 0 is kept as written and counts for nothing. Do not upload both
layouts for the same dates: they describe the same deliveries twice.

## Rooms

Rooms are data, not code: an admin keeps the list under **Settings > Rooms** (any names, any number of
rooms, a pax each, the order, on or off). Seeded with VIP 1, VIP 1.1, VIP 2, VIP 2.1, VIP 3, VIP 4, VIP 5;
only VIP 1 and VIP 1.1 have a pax (2 each, given by the clinic), the others show "Pax not set" (no limit)
until an admin fills them in.

- **Two rules**, applied by the database whenever a booking is saved from the app or by MJ AI
  (`app_private.check_room`), and mirrored for the screens in `src/features/rooms/occupancy.ts`:
  1. *One group per room at a time* (a switch in Settings, on by default).
  2. *No more people in a room than its pax.*
  A refusal is a sentence for staff: "VIP 3 is taken by ... from 1:00 pm to 2:00 pm."
- **A group** is bookings that come together. They share a room as one block. A group is made by
  "They come together" in the room picker, by "Yes, one group" on the room board, or automatically when
  bookings are saved together into the same room at an overlapping time (the chat says so before saving).
  "Comes alone" on the appointment undoes it.
- **How long a booking holds its room:** until its **Until** time; without one, the usual length from
  Settings (60 minutes by default).
- **How a booking finds its room:** bookings keep the room as text (what the sheet and a typed message
  give) and a database trigger links it to the list by a forgiving key ("vip3" = "VIP 3"). Renaming a room
  renames it on its bookings; a room with bookings is switched off, not deleted. Room text that is not in
  the list (in the October sheet: "VIP 2 (sofa)", "VIP 2 (bed)", "Tresure", "Lab", "X") stays on the booking
  and shows under **No room yet** until the room is added or another is picked.
- **The room board** (Schedule > By room): a lane per room, the day left to right, a Now line, free / in
  use per room, and a tray of bookings without a room with **Choose room**. The sheet import is not
  refused when it breaks a rule; the board shows those rooms in red with the way to fix them.

## How it is built

```
src/app/             routes (Next.js 16 App Router; every page is a static shell with streamed data)
src/features/agent/  MJ AI: the conversation (context), the thread, composer, cards, the desktop dock
src/features/view/   mobile / desktop mode: the choice (cookie), the toggle, the phone preview
src/features/rooms/  rooms: who is where and when (occupancy.ts), the room board, picker, phone view, settings
src/features/        one folder per domain: queries (reads), actions (Server Functions), components
src/components/shell the two shells (desktop sidebar + dock, mobile tabs)
src/lib/engine/      the deterministic engine: catalog, sheet + DO listing readers, recon, Excel report
src/lib/ai/          Claude client, prompts, NRIC / phone redaction
src/lib/supabase/    per-user client (RLS), secret-key client (staff accounts only)
supabase/migrations  schema, row-level security, the audited write functions, catalog seed
```

- **MJ AI runs on Claude**, the only reader of typed messages: `claude-haiku-5-5` at medium effort reads
  typed bookings and corrections (`CLAUDE_MODEL_PARSE`), `claude-sonnet-5-5` answers questions and suggests
  recon matches (`CLAUDE_MODEL`). On a 14-message booking test (invented names, 3 runs each, 2026-12-06)
  Haiku at medium got 41 of 42 right against Sonnet's 42; at low effort it read "today" as no date.
  There is no rule-based fallback: if Claude is unreachable the app says so and saves nothing. It drafts
  bookings, applies corrections, proposes status changes and edits, suggests likely name matches in the
  recon and answers questions through read-only tools. A person confirms every result before it is saved.
- **The model is not trusted where it matters.** A date counts only if the model says the message stated it
  (otherwise the day on screen is used and marked *assumed*); a DO number in the Package line is always
  recorded; a correction is matched back to its draft by customer, so an NRIC can never move to another
  person.
- **The design system** is in `src/app/globals.css`: a luminous canvas, white and glass surfaces, the orb
  (MJ AI's presence), a display serif for greetings and page titles, and the violet-to-cyan gradient kept for
  AI and nothing else.
- **The recon is rule-based and deterministic.** The same data always gives the same result. Claude never
  decides a result.
- **Results** use the approved wording: `NO DO`, `NOT TALLY`, `DO, NO APPOINTMENT`, `OK`, `NOT CHECKED`.
  The Excel export has the three flat sheets (To check / Tally OK / Not checked).

## Security

- Staff accounts only; public sign-up is switched off in `supabase/config.jsonc`.
- **The browser can only read.** Row-level security limits reads to active staff, and no role has write
  access to any table. Every write is a database function that checks the caller's role and writes the audit
  row in the same transaction, so a change cannot exist without its audit entry.
- **AI vs human vs import is always recorded** (`via` on every audit row; "Read by MJ AI" on the record).
- **NRIC / passport numbers:** the full value is not readable through the API at all (column not granted).
  Screens and exports show the masked form. MJ staff and admins can reveal one number at a time; each reveal
  is logged. NRIC, passport and phone numbers are replaced with placeholders before text is sent to Claude.
- Secrets live in `.env.local` only. `SUPABASE_SECRET_KEY` is used for exactly two things: creating staff
  accounts and the first-admin claim.
- The dev server's log of Server Function calls is switched off (`logging.serverFunctions` in
  `next.config.ts`): those calls carry typed bookings, which must not land in a terminal or a log file.

On the VPS (see `deploy/README.md`): HTTPS only, login required (no IP allow-list, so staff phones work),
fresh Supabase secrets that never match the local defaults, every internal port on 127.0.0.1, a long
`SETUP_CODE`, and a daily database backup kept 14 days on the server.

## Verified

- **December 2026 data (2026-12-15, local database):** both files were imported through "Import a file" as
  the admin. Appointment sheet: 62 new over 23 day tabs, 6 needing a look. DO listing: 46 lines in 34
  documents, 1 to 5 Dec, no warnings. Reconciliation for 1 to 5 Dec then showed To check 32 (NO DO 20,
  NOT TALLY 4, DO, NO APPOINTMENT 8), Tally OK 4, Not checked 35. The changed `import_do_listing` was run as
  the admin in a transaction that was rolled back: the same file again changes nothing; a new DO on a bill
  already on file leaves the bill's earlier DO in place; a DO re-exported with one product fewer drops that
  line only. The same day on the server: backup, migration, the same clean-up, the new build, then both
  files through the deployed app, with the same import counts and the same recon numbers for 1 to 5 Dec.
  **Not done:** the Excel export and MJ AI were not tried on the December data, and the rolled-back
  function check was run locally only.
- **DO number shown and matched on (2026-12-15, local, then the server):** in the running app for 1 to 5 Dec
  the table, the row panel and the phone's cards show the DO number, and the Excel export has the "DO No."
  column (18 columns, 33 rows on the first sheet). Three appointments carry a DO number that is in the
  listing; their 4 rows are OK by that number (the DO is dated the day after the visit). The numbers are
  now To check 33 (NO DO 20, NOT TALLY 4, DO, NO APPOINTMENT 9), Tally OK 4, Not checked 34. Against the
  figures above: Not checked is one lower because a mock-up no-show on 5 Dec was removed, and DO, NO
  APPOINTMENT is one higher because a line of one customer's DO is no longer offered as a possible match
  to another customer whose appointment names a different DO (that row stays NOT TALLY). The deployed
  site, after the build was shipped, shows the same numbers, the "DO No." column in the table, and an
  Excel export with the column on all three sheets (33, 4 and 34 rows; filled on 10, 4 and 0 of them).
  **Not done:** MJ AI's answers with DO numbers were not tried, and the row panel and the phone's cards
  were looked at locally only.
- **Engine parity:** `npm test` runs 206 engine tests. On the October 2026 sample the TypeScript engine matches the
  Python bot row for row: To check 120 (NO DO 41, NOT TALLY 31, DO, NO APPOINTMENT 48), Tally OK 53,
  Not checked 191. The parity test needs `catalog/Oct 2026.xlsx`, `catalog/IssueDOListing.xlsx` and
  `.parity/reference.json` (`scripts/parity/dump_reference.py` regenerates it with the bot's Python).
  Named spot checks on those files are read from `.parity/known-cases.json`. Both are git-ignored because
  they name patients; without them those tests skip. The committed fixtures in `tests/engine/fixtures/` use
  invented names only (`scripts/parity/dump_synthetic.py` regenerates them).
- **In the running app:** the same two files imported through "Import a file" give the same numbers on the
  Reconciliation page; re-importing the sheet reports 164 unchanged. Recon decisions and undo and the three
  Excel exports were exercised.
- **MJ AI, against the real Claude API, in both modes (2026-12-05):** booking from pasted text, correcting
  drafts in words, saving, a status change, an edit to an existing booking (old next to new, applied on
  confirmation), questions with tappable data cards, and the recon read-out from the Reconciliation page.
  Not yet tried on a real phone: mobile mode was tested in the phone preview on a computer.
- **Rooms (2026-12-05):** `tests/rooms/occupancy.test.ts` covers the room logic (34 tests, invented names).
  The database rules were exercised as a signed-in admin inside a transaction that was rolled back: saving
  two people together into one room (one group), a second group refused, back-to-back allowed, over the pax
  refused, "comes with", leaving a group refused while it would clash, a rename following onto bookings, a
  delete refused, a new room picking up bookings typed with its name, and the one-group rule switched off.
  In the running app on the October data: the room board, the room picker (free / taken / "They come
  together"), the Until field, Settings > Rooms, the phone's Rooms view, and one room question to MJ AI
  against the real Claude API. **Not done:** no room was actually assigned or saved from the screens (that
  would have changed stored bookings), and the appointment sheet was not re-imported: the next re-import
  will report as *updated* the few entries whose time is a range ("1-2pm"), because their end time is now
  stored.
- **The day timeline, the list and quick status / remarks (2026-12-05):** `tests/appointments/day-layout.test.ts`
  covers the layout (columns, bookings side by side, the Now position in a list). Clicked through in the running
  app on seven throwaway bookings on a far-off date, which were removed afterwards with their audit rows: the
  tick on the phone list, the timeline and the list; the quick panel (a remark saved, No-show set); the status
  menu and typing a remark in a list row; the same controls on the Appointments page; the Remarks box in the
  booking; and the Now line on today's schedule. **Known gap:** a remark added here to a booking that came from
  the sheet is replaced by the sheet's remark if that sheet is imported again (a status set here is kept).
- New migrations are applied to a database that already has data with `npx supabase migration up`
  (`npm run db:reset` wipes it).

## Where it differs from the bot

- **CS records the DO number on the appointment** (the card's "DO number" box), which the bot had no screen for.
- **A DO number written in the Package line is always recorded** as the appointment's DO number on a new
  booking, typed or keyed in. The bot depends on Claude listing it, and Claude sometimes copies it into
  Package only. Removing it later (CS, or an edit) sticks.
- **Doctor lists and recon rules** are edited in Settings instead of environment variables.
- **Rooms are a configured list with a pax and a one-group rule**, with a room board. The bot kept the room
  as free text and had no clash check (it was a proposal there). Bookings also have an optional end time.
- **Revealing a full NRIC** is a logged action; the bot showed the masked form only.
- **Existing bookings can be changed in words** ("move Alice Tan to 3pm tomorrow"). In the bot this was a
  proposal that was never decided.
- **The per-DO export ('DOListing') is read here**; the bot only knows the Issue DO Listing. The bot's
  reader for that older layout is untouched (the parity tests still compare it with the Python).
- **The recon matches on the DO number and the report shows it.** A pass before the name matching takes
  the DO whose number is written on the appointment (`MATCHED_DO` in `src/lib/engine/recon.ts`), and the
  report has 18 columns: the bot's 17 plus "DO No.". With a listing that has no DO numbers neither does
  anything, so the parity tests compare the other 17 columns with the Python and check that this one is
  empty.
- **Two things from the December 2026 sheet the bot's reader never saw:** a room cell spelt "posponed"
  marks the booking postponed, and a public holiday's tab ("PH 2512 (Fri)") is read as that day.
- **Two faults found while testing are fixed here.** (1) After a correction that removes or reorders
  drafts, drafts were matched by position, so a remaining draft could inherit another person's NRIC. The
  bot's `app/intake.py` has the same position matching (read, not run). (2) A message with no date could
  come back dated today because the model guessed; the model now has to say whether the date was stated.
  The bot uses the same prompt, so it may do the same; that was not tested there.

## Open questions (carried over from the bot; not confirmed by the business)

1. **MJO is assumed to be billed in another system.** 116 of the 316 October treatment rows are skipped for
   this reason. Change it in Settings > Recon rules if wrong.
2. **Refs from other outlets** and "Tresure" packages are assumed to be verified elsewhere.
3. **Consultations need no DO.**
4. **The gluta add-on is billed as HP1030** (PLAQX & GLUTA IV).
5. **16 treatments have no DO product code yet** (B12, Twinrix, vaccines, Exosome, Stem cell, NK, EECP and
   others), so they show as "not checked". The Catalog page lists them.
6. **An appointment's DO number that is not in the listing.** The recon now matches on the DO number and
   shows it (asked for on 2026-12-15, see "The DO listing comes in two layouts"). Still open: an
   appointment that carries a DO number the uploaded listing does not have (a DO issued before the
   listing's dates, such as an earlier session's) is reported as NOT TALLY unless the same customer has
   another DO for that product near the date. Whether CS writes the DO of the visit or the DO the package
   was first issued on has not been asked.
7. **The official treatment name list** is still pending; the catalog was built from the October data.
8. **Rooms (asked on 2026-12-05, not yet answered by MJ staff):** the pax of VIP 2, 2.1, 3, 4 and 5; how long
   a treatment usually holds a room (60 minutes is a placeholder); whether "VIP 2 (sofa)" / "VIP 2 (bed)" in
   the sheet are VIP 2 and VIP 2.1; and what the sheet's cell colours (yellow, cyan, orange) mean: they are
   not read on import.
9. **December DO listing (not asked yet):** every line says Status "Active". If the export can also list
   a cancelled DO, it is counted as delivered today. Also unknown: whether "Printed" means anything for the
   recon.
10. **Treatments in the December sheet that the catalog does not know:** "Screening", "Hep B vaccination"
    / "Hepatitis B inj", "ascorbic acid", "PRP hair". They show as NOT CHECKED until added on the Catalog
    page. A time written as "1230" (no am/pm, no dot) is read as 12:00, as the bot does.

## Behaviour inherited from the bot that is worth a decision

- "Not a match" on a rule-based suggestion does not stop the same line being suggested on the next run.
- A sheet entry is identified by date + doctor column + name + time. If staff change the time or the
  spelling in the sheet and re-import, the old entry is removed and a new one created, which drops any recon
  decision recorded on the old one.

## Not built (the bot had them, or they were only proposed)

- Scheduled pushes (the bot's 08:30 schedule picture and 10:30 recon summary to Telegram). The board and the
  recon page are live instead.
- Storing uploaded files: only their rows are stored.
- Telegram Mini App was a proposal in the bot project and remains undecided; so was a per-DO import, which
  is now read here (see "The DO listing comes in two layouts") without the DO-number matching. (Room
  clashes are now refused when saving and shown on the room board; there is still no check that a doctor is
  double-booked.)
- On the room board: booking by clicking an empty slot, dragging a booking to another room, and holding a
  room without a booking ("VIP 3 reserved for a video shoot"). Day notes like that in the sheet are still
  not imported.

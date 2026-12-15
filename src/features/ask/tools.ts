import "server-only";

import { listAppointments } from "@/features/appointments/queries";
import { APPT_STATUSES, type ApptStatus } from "@/features/appointments/types";
import type { AgentCard, MiniAppt } from "@/features/intake/types";
import { getCatalog } from "@/features/reference/engine";
import { runReconFor } from "@/features/recon/run";
import { buildRoomDay, roomChoices, roomNow, toClock, toMinutes } from "@/features/rooms/occupancy";
import { getRoomRules, listRooms } from "@/features/rooms/queries";
import { diffDays, formatRange, isIsoDate } from "@/lib/dates";
import { friendlyName } from "@/lib/format";
import { nameKey, nameScore, nameVariants } from "@/lib/engine";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";

/**
 * The read-only tools Claude can call to answer a question. Each runs as the signed-in staff
 * member (row-level security applies), returns plain JSON, and never includes NRIC numbers.
 */

type Schema = Record<string, unknown>;
const nullable = (schema: Schema): Schema => ({ anyOf: [schema, { type: "null" }] });
const date: Schema = { type: "string", format: "date" };

function tool(name: string, description: string, properties: Record<string, Schema>) {
  return {
    name,
    description,
    strict: true,
    input_schema: {
      type: "object" as const,
      properties,
      required: Object.keys(properties),
      additionalProperties: false,
    },
  };
}

export function askTools(doctors: string[]) {
  return [
    tool("list_appointments", "List appointments in a date range with optional filters. Returns count and up to 60 rows.", {
      date_from: date,
      date_to: date,
      doctor: nullable({ type: "string", enum: doctors }),
      treatment: nullable({ type: "string", description: "Treatment code or name, e.g. NAD or 'immune booster'" }),
      customer: nullable({ type: "string" }),
      status: nullable({ type: "string", enum: ["scheduled", "done", "no_show", "cancelled", "postponed"] }),
    }),
    tool(
      "recon_summary",
      "Run the appointment vs DO reconciliation for a date range. Returns the same result counts as the Reconciliation page (NO DO, NOT TALLY, DO, NO APPOINTMENT, OK, NOT CHECKED), the reasons, a breakdown by doctor and by treatment, and the NO DO rows.",
      { date_from: date, date_to: date },
    ),
    tool("list_do_lines", "List DO listing lines (CS system) by document date with optional product / customer filter. do_no is the DO's own number (empty when the listing has none); doc_no is the bill it was issued from.", {
      date_from: date,
      date_to: date,
      product: nullable({ type: "string" }),
      customer: nullable({ type: "string" }),
    }),
    tool("find_customer", "Find a customer's appointments and DO lines by (partial / fuzzy) name.", {
      name: { type: "string" },
    }),
    tool(
      "room_schedule",
      "The rooms on one day: each room's pax, who is in it and when, whether it is free at a given time, anything that breaks the room rules, and the bookings that have no room yet with the rooms each could go in. Use it for every question about rooms.",
      {
        date,
        at_time: nullable({ type: "string", description: "HH:MM 24-hour: also say which rooms are free at this time" }),
      },
    ),
  ];
}

type Args = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

function range(args: Args): [string, string] {
  const from = args.date_from;
  const to = args.date_to;
  if (!isIsoDate(from) || !isIsoDate(to)) throw new Error("date_from and date_to must be YYYY-MM-DD");
  if (from > to) throw new Error("date_from is after date_to");
  if (diffDays(to, from) > 370) throw new Error("The range is too long: ask for at most one year at a time");
  return [from, to];
}

async function listAppointmentsTool(args: Args) {
  const [from, to] = range(args);
  const catalog = await getCatalog();
  const doctor = str(args.doctor);
  const status = str(args.status);
  const customer = str(args.customer);
  const treatment = str(args.treatment);
  const code = treatment ? catalog.resolveCode(treatment) : null;
  if (treatment && !code) return { count: 0, appointments: [], note: `No treatment in the catalog matches "${treatment}"` };
  const keys = customer ? nameVariants(customer) : [];

  const rows = [];
  for (const a of await listAppointments(from, to)) {
    if (doctor && (a.doctor ?? "").toLowerCase() !== doctor.toLowerCase()) continue;
    if (status && a.status !== status) continue;
    if (code && !a.items.some((i) => i.code === code)) continue;
    if (customer && nameScore(keys, nameVariants(a.customerName, a.altNames)) < 80) continue;
    rows.push({
      id: a.id,
      date: a.date,
      time: a.timeStart,
      until: a.timeEnd,
      customer: a.customerName,
      doctor: a.doctor,
      schedule_column: a.listDoctor,
      room: a.room,
      status: a.status,
      tags: a.tags,
      treatments: a.items.map((i) => (i.code ? catalog.name(i.code) : `?${i.raw}`)),
    });
  }
  return { count: rows.length, appointments: rows.slice(0, 60), truncated: rows.length > 60 };
}

type Tally = Record<string, number>;
const bump = (t: Tally, key: string) => {
  t[key] = (t[key] ?? 0) + 1;
};

/**
 * The recon in the same words and numbers as the Reconciliation page (one row per appointment
 * treatment or unlinked DO line), so an answer never disagrees with what staff see on screen.
 */
async function reconSummaryTool(args: Args) {
  const [from, to] = range(args);
  const { rows, catalog, summary } = await runReconFor(from, to);

  const byDoctor = new Map<string, { appointments: Set<number>; results: Tally }>();
  const byTreatment = new Map<string, Tally>();
  const notTallyReasons: Tally = {};
  for (const x of rows) {
    if (x.result === "NOT TALLY") bump(notTallyReasons, x.remark.split(":")[0]);
    if (!x.item) continue;
    const a = x.item.item.appt;
    const doctor = a.doctor || "No doctor";
    const d = byDoctor.get(doctor) ?? { appointments: new Set<number>(), results: {} };
    d.appointments.add(a.id);
    bump(d.results, x.result);
    byDoctor.set(doctor, d);
    const treatment = x.item.item.code ? catalog.name(x.item.item.code) : `?${x.item.item.raw}`;
    const t = byTreatment.get(treatment) ?? {};
    bump(t, x.result);
    byTreatment.set(treatment, t);
  }

  return {
    period: [from, to],
    do_listing_on_file: summary.coverage,
    what_a_row_is: "One row per treatment on an appointment, plus one row per delivered DO line with no appointment.",
    results: {
      "NO DO": summary.noDo,
      "NOT TALLY": summary.notTally,
      "DO, NO APPOINTMENT": summary.doOnly,
      OK: summary.tally,
      "NOT CHECKED": summary.notChecked,
    },
    not_tally_reasons: notTallyReasons,
    not_checked_reasons: summary.notCheckedBreakdown.map((b) => ({ reason: b.label, rows: b.count })),
    by_doctor: [...byDoctor.entries()]
      .map(([doctor, d]) => ({ doctor, appointments: d.appointments.size, rows: d.results }))
      .sort((a, b) => b.appointments - a.appointments),
    by_treatment: [...byTreatment.entries()]
      .map(([treatment, results]) => ({ treatment, rows: results }))
      .sort((a, b) => (b.rows["NO DO"] ?? 0) - (a.rows["NO DO"] ?? 0))
      .slice(0, 25),
    no_do_rows: summary.noDoRows.slice(0, 40).map((x) => ({
      date: x.day,
      customer: x.item?.item.appt.customerName,
      doctor: x.item?.item.appt.doctor,
      treatment: x.item?.item.code ? catalog.name(x.item.item.code) : `?${x.item?.item.raw ?? ""}`,
      remark: x.remark,
    })),
    no_do_rows_truncated: summary.noDoRows.length > 40,
  };
}

async function listDoLinesTool(args: Args) {
  const [from, to] = range(args);
  const product = str(args.product)?.toUpperCase() ?? null;
  const customer = str(args.customer);
  const keys = customer ? nameVariants(customer) : [];
  const supabase = await createClient();
  const rows = await fetchAll<{
    do_no: string | null;
    doc_no: string;
    trxn_date: string;
    customer_name: string;
    product_code: string;
    product_name: string;
    qty_delivered: number;
    qty_left: number;
    delivery_status: string;
  }>((a, b) =>
    supabase
      .from("do_lines")
      .select("do_no, doc_no, trxn_date, customer_name, product_code, product_name, qty_delivered, qty_left, delivery_status")
      .gte("trxn_date", from)
      .lte("trxn_date", to)
      .order("trxn_date")
      .order("doc_no")
      .order("id")
      .range(a, b),
  );
  const out = rows.filter((r) => {
    if (product && !`${r.product_code} ${r.product_name}`.toUpperCase().includes(product)) return false;
    if (customer && nameScore(keys, nameVariants(r.customer_name)) < 80) return false;
    return true;
  });
  return {
    count: out.length,
    lines: out.slice(0, 80).map((r) => ({
      do_no: r.do_no ?? "",
      doc_no: r.doc_no,
      date: r.trxn_date,
      customer: r.customer_name,
      product_code: r.product_code,
      product_name: r.product_name,
      qty_delivered: Number(r.qty_delivered),
      qty_left: Number(r.qty_left),
      status: r.delivery_status,
    })),
    truncated: out.length > 80,
  };
}

async function findCustomerTool(args: Args) {
  const name = str(args.name);
  if (!name) throw new Error("name is required");
  const q = nameKey(name);
  if (!q) return { appointments: [], do_lines: [] };
  const keys = nameVariants(name);
  // Narrow in the database by the most distinctive word, then score properly in code.
  const token = q.split(" ").sort((a, b) => b.length - a.length)[0];
  const catalog = await getCatalog();
  const supabase = await createClient();

  const [apptRes, lineRes] = await Promise.all([
    supabase
      .from("appointments")
      .select("id, appt_date, time_start, customer_name, alt_names, doctor, status, appointment_items(treatment_code, raw_text, position)")
      .is("deleted_at", null)
      .ilike("customer_key", `%${token}%`)
      .order("appt_date", { ascending: false })
      .limit(300),
    supabase
      .from("do_lines")
      .select("do_no, doc_no, trxn_date, customer_name, product_code, product_name, qty_delivered, qty_left, delivery_status")
      .ilike("customer_key", `%${token}%`)
      .order("trxn_date", { ascending: false })
      .limit(600),
  ]);
  if (apptRes.error) throw new Error(apptRes.error.message);
  if (lineRes.error) throw new Error(lineRes.error.message);

  const appointments = (apptRes.data ?? [])
    .map((a) => ({ a, score: nameScore(keys, nameVariants(a.customer_name, a.alt_names)) }))
    .filter(({ a, score }) => score >= 80 || nameKey(a.customer_name).includes(q))
    .sort((x, y) => y.score - x.score || y.a.appt_date.localeCompare(x.a.appt_date))
    .slice(0, 15)
    .map(({ a }) => ({
      id: a.id,
      date: a.appt_date,
      time: a.time_start,
      customer: a.customer_name,
      doctor: a.doctor,
      status: a.status,
      treatments: [...a.appointment_items]
        .sort((x, y) => x.position - y.position)
        .map((i) => (i.treatment_code ? catalog.name(i.treatment_code) : `?${i.raw_text}`)),
    }));

  const doLines = (lineRes.data ?? [])
    .map((r) => ({ r, score: nameScore(keys, nameVariants(r.customer_name)) }))
    .filter(({ r, score }) => score >= 80 || nameKey(r.customer_name).includes(q))
    .sort((x, y) => y.score - x.score || y.r.trxn_date.localeCompare(x.r.trxn_date))
    .slice(0, 30)
    .map(({ r }) => ({
      do_no: r.do_no ?? "",
      doc_no: r.doc_no,
      date: r.trxn_date,
      customer: r.customer_name,
      product_code: r.product_code,
      product_name: r.product_name,
      qty_delivered: Number(r.qty_delivered),
      qty_left: Number(r.qty_left),
      status: r.delivery_status,
    }));

  return { appointments, do_lines: doLines };
}

/**
 * One day by room, worked out by the same functions as the room board, so an answer never
 * disagrees with the screen. Which room a booking could go in is decided here by rule, not by
 * the model: it only puts the result into words.
 */
async function roomScheduleTool(args: Args) {
  const day = args.date;
  if (!isIsoDate(day)) throw new Error("date must be YYYY-MM-DD");
  const at = toMinutes(str(args.at_time));
  if (str(args.at_time) && at === null) throw new Error("at_time must be HH:MM (24-hour)");
  const [rooms, rules, appts, catalog] = await Promise.all([listRooms(), getRoomRules(), listAppointments(day, day), getCatalog()]);
  const board = buildRoomDay(rooms, appts, rules);
  const treatments = (a: (typeof appts)[number]) => a.items.map((i) => (i.code ? catalog.name(i.code) : `?${i.raw}`));

  return {
    date: day,
    rules: {
      one_group_per_room: rules.oneGroup,
      minutes_assumed_when_a_booking_has_no_end_time: rules.defaultMinutes,
      note: "People who come together are one group and may share a room, up to its pax. pax null = no limit set.",
    },
    rooms: board.lanes.map((lane) => ({
      room: lane.room.name,
      pax: lane.room.pax,
      switched_off: !lane.room.active,
      ...(at !== null ? { free_at_that_time: roomNow(lane, at).state === "free" } : {}),
      bookings: lane.blocks.map((b) => ({
        from: toClock(b.start),
        to: toClock(b.end),
        end_time_assumed: b.endAssumed,
        people: b.appts.map((a) => a.customerName),
        appointment_ids: b.appts.map((a) => a.id),
      })),
      no_time_set: lane.untimed.map((a) => a.customerName),
      problem: lane.clash ? "two groups in the room at the same time" : lane.overPax ? "more people than its pax" : null,
    })),
    without_a_room: board.unassigned.map((a) => ({
      id: a.id,
      time: a.timeStart,
      until: a.timeEnd,
      customer: a.customerName,
      treatments: treatments(a),
      room_text_not_in_the_list: a.room || null,
      rooms_it_could_go_in: a.timeStart
        ? roomChoices(rooms, appts, { id: a.id, timeStart: a.timeStart, timeEnd: a.timeEnd, groupId: a.groupId }, rules)
            .filter((c) => c.state === "free")
            .map((c) => c.room.name)
        : "no time set, so nothing can be checked",
    })),
    counts: {
      rooms: board.lanes.length,
      free_at_that_time: at !== null ? board.lanes.filter((l) => roomNow(l, at).state === "free").length : null,
      with_a_problem: board.lanes.filter((l) => l.clash || l.overPax).length,
      without_a_room: board.unassigned.length,
    },
  };
}

/** Run one tool call. Throws on bad input; the caller reports the error back to Claude. */
export async function runAskTool(name: string, input: unknown): Promise<unknown> {
  const args = (input && typeof input === "object" ? input : {}) as Args;
  switch (name) {
    case "list_appointments":
      return listAppointmentsTool(args);
    case "recon_summary":
      return reconSummaryTool(args);
    case "list_do_lines":
      return listDoLinesTool(args);
    case "find_customer":
      return findCustomerTool(args);
    case "room_schedule":
      return roomScheduleTool(args);
    default:
      throw new Error(`Unknown tool ${name}`);
  }
}

const STATUSES: readonly string[] = APPT_STATUSES;

function miniAppts(rows: unknown): MiniAppt[] {
  if (!Array.isArray(rows)) return [];
  const out: MiniAppt[] = [];
  for (const raw of rows) {
    const r = (raw ?? {}) as Record<string, unknown>;
    if (typeof r.id !== "number" || !isIsoDate(r.date)) continue;
    out.push({
      id: r.id,
      date: r.date,
      time: typeof r.time === "string" ? r.time : null,
      customer: typeof r.customer === "string" ? r.customer : "",
      doctor: typeof r.doctor === "string" ? r.doctor : null,
      status: (typeof r.status === "string" && STATUSES.includes(r.status) ? r.status : "scheduled") as ApptStatus,
      treatments: Array.isArray(r.treatments)
        ? r.treatments.filter((t): t is string => typeof t === "string").map((t) => friendlyName(t.replace(/^\?/, "")))
        : [],
    });
  }
  return out;
}

/**
 * The data behind a tool call, as a card the chat can show under the answer: the appointments it
 * listed (tap one to open it) or the recon counts (tap to open the page). Null when there is
 * nothing worth showing.
 */
export function cardForTool(name: string, input: unknown, output: unknown): AgentCard | null {
  const args = (input && typeof input === "object" ? input : {}) as Args;
  const out = (output && typeof output === "object" ? output : {}) as Record<string, unknown>;
  const from = isIsoDate(args.date_from) ? args.date_from : null;
  const to = isIsoDate(args.date_to) ? args.date_to : null;

  if (name === "list_appointments" || name === "find_customer") {
    const items = miniAppts(out.appointments);
    if (items.length === 0) return null;
    return {
      kind: "appointments",
      label: name === "find_customer" ? (str(args.name) ?? "") : "",
      from,
      to,
      total: typeof out.count === "number" ? out.count : items.length,
      items: items.slice(0, 8),
    };
  }
  if (name === "room_schedule" && isIsoDate(out.date)) {
    const counts = (out.counts ?? {}) as Record<string, unknown>;
    const n = (key: string) => (typeof counts[key] === "number" ? (counts[key] as number) : 0);
    return {
      kind: "rooms",
      date: out.date,
      at: str(args.at_time),
      rooms: n("rooms"),
      free: typeof counts.free_at_that_time === "number" ? counts.free_at_that_time : null,
      problems: n("with_a_problem"),
      unassigned: n("without_a_room"),
    };
  }
  if (name === "recon_summary" && from && to) {
    const results = (out.results ?? {}) as Record<string, unknown>;
    const n = (key: string) => (typeof results[key] === "number" ? (results[key] as number) : 0);
    return {
      kind: "recon",
      from,
      to,
      counts: {
        noDo: n("NO DO"),
        notTally: n("NOT TALLY"),
        doOnly: n("DO, NO APPOINTMENT"),
        tally: n("OK"),
        notChecked: n("NOT CHECKED"),
      },
    };
  }
  return null;
}

/** What to show the user while a tool runs. */
export function describeToolCall(name: string, input: unknown): string {
  const args = (input && typeof input === "object" ? input : {}) as Args;
  const span = isIsoDate(args.date_from) && isIsoDate(args.date_to) ? formatRange(args.date_from, args.date_to) : "";
  switch (name) {
    case "list_appointments":
      return `Looking at appointments${span ? `, ${span}` : ""}…`;
    case "recon_summary":
      return `Running the recon${span ? ` for ${span}` : ""}…`;
    case "list_do_lines":
      return `Reading the DO listing${span ? `, ${span}` : ""}…`;
    case "find_customer":
      return `Looking up ${str(args.name) ?? "the customer"}…`;
    case "room_schedule":
      return `Looking at the rooms${isIsoDate(args.date) ? `, ${formatRange(args.date, args.date)}` : ""}…`;
    default:
      return "Working…";
  }
}

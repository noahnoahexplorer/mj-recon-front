import "server-only";

import type { IsoDate } from "@/lib/dates";
import type { Database } from "@/lib/supabase/database.types";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient, type ServerClient } from "@/lib/supabase/server";
import type { Appointment, ApptItem, ApptStatus, WriteVia } from "./types";

type ItemRow = Pick<
  Database["public"]["Tables"]["appointment_items"]["Row"],
  "id" | "treatment_code" | "raw_text" | "session_no" | "session_total" | "from_remarks" | "note" | "position"
>;

/** Every appointment column staff may read. `nric` is deliberately absent (not granted). */
export const APPT_COLUMNS =
  "id, appt_date, time_text, time_start, time_end, customer_name, customer_key, alt_names, nric_masked, member_code, " +
  "doctor, list_doctor, room, room_id, group_id, room_staff, agent, tags, doc_refs, package_text, treatment_text, remarks, status, " +
  "status_source, needs_review, review_notes, source, source_key, sheet_ref, raw_text, created_via, created_by, " +
  "created_at, updated_via, updated_by, updated_at, deleted_at";

const ITEM_COLUMNS = "id, treatment_code, raw_text, session_no, session_total, from_remarks, note, position";

export const APPT_SELECT = `${APPT_COLUMNS}, appointment_items(${ITEM_COLUMNS})`;

export type ApptRow = {
  id: number;
  appt_date: string;
  time_text: string;
  time_start: string | null;
  time_end: string | null;
  customer_name: string;
  customer_key: string;
  alt_names: string[];
  nric_masked: string;
  member_code: string;
  doctor: string | null;
  list_doctor: string | null;
  room: string;
  room_id: number | null;
  group_id: string | null;
  room_staff: string;
  agent: string;
  tags: string[];
  doc_refs: string[];
  package_text: string;
  treatment_text: string;
  remarks: string;
  status: string;
  status_source: string;
  needs_review: boolean;
  review_notes: string[];
  source: string;
  source_key: string | null;
  sheet_ref: string;
  raw_text: string;
  created_via: string;
  created_by: string | null;
  created_at: string;
  updated_via: string;
  updated_by: string | null;
  updated_at: string;
  deleted_at: string | null;
  appointment_items: ItemRow[];
};

function toItem(row: ItemRow): ApptItem {
  return {
    id: row.id,
    code: row.treatment_code,
    raw: row.raw_text,
    sessionNo: row.session_no,
    sessionTotal: row.session_total,
    fromRemarks: row.from_remarks,
    note: row.note,
  };
}

export function toAppointment(row: ApptRow): Appointment {
  return {
    id: row.id,
    date: row.appt_date,
    timeText: row.time_text,
    timeStart: row.time_start,
    timeEnd: row.time_end,
    customerName: row.customer_name,
    altNames: row.alt_names,
    nricMasked: row.nric_masked,
    memberCode: row.member_code,
    doctor: row.doctor,
    listDoctor: row.list_doctor,
    room: row.room,
    roomId: row.room_id,
    groupId: row.group_id,
    roomStaff: row.room_staff,
    agent: row.agent,
    tags: row.tags,
    docRefs: row.doc_refs,
    packageText: row.package_text,
    treatmentText: row.treatment_text,
    remarks: row.remarks,
    status: row.status as ApptStatus,
    statusSource: row.status_source,
    needsReview: row.needs_review,
    reviewNotes: row.review_notes,
    source: row.source as "app" | "xlsx",
    sheetRef: row.sheet_ref,
    rawText: row.raw_text,
    createdVia: row.created_via as WriteVia,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedVia: row.updated_via as WriteVia,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
    items: [...row.appointment_items].sort((a, b) => a.position - b.position || a.id - b.id).map(toItem),
  };
}

/** Appointments of a date range, in schedule order (day, time with untimed last, then id). */
export async function listAppointments(
  start: IsoDate,
  end: IsoDate = start,
  client?: ServerClient,
): Promise<Appointment[]> {
  const supabase = client ?? (await createClient());
  const rows = await fetchAll<ApptRow>((from, to) =>
    supabase
      .from("appointments")
      .select(APPT_SELECT)
      .is("deleted_at", null)
      .gte("appt_date", start)
      .lte("appt_date", end)
      .order("appt_date")
      .order("time_start", { nullsFirst: false })
      .order("id")
      .range(from, to)
      .overrideTypes<ApptRow[], { merge: false }>(),
  );
  return rows.map(toAppointment);
}

export async function getAppointment(id: number, client?: ServerClient): Promise<Appointment | null> {
  const supabase = client ?? (await createClient());
  const { data, error } = await supabase
    .from("appointments")
    .select(APPT_SELECT)
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
    .overrideTypes<ApptRow, { merge: false }>();
  if (error) throw new Error(error.message);
  return data ? toAppointment(data) : null;
}

/** Number of appointments per day in a range (for the calendar dots and the week strip). */
export async function countByDay(start: IsoDate, end: IsoDate): Promise<Record<IsoDate, number>> {
  const supabase = await createClient();
  const rows = await fetchAll<{ appt_date: string }>((from, to) =>
    supabase
      .from("appointments")
      .select("appt_date")
      .is("deleted_at", null)
      .gte("appt_date", start)
      .lte("appt_date", end)
      .order("appt_date")
      .order("id")
      .range(from, to),
  );
  const out: Record<IsoDate, number> = {};
  for (const r of rows) out[r.appt_date] = (out[r.appt_date] ?? 0) + 1;
  return out;
}

export type TimelineEntry = {
  id: number;
  ts: string;
  actor: string | null;
  actorName: string;
  via: string;
  action: string;
  detail: unknown;
};

/** The audit trail of one appointment, newest first. */
export async function getAppointmentTimeline(id: number): Promise<TimelineEntry[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("audit_log")
    .select("id, ts, actor, via, action, detail")
    .eq("entity", "appointment")
    .eq("entity_id", String(id))
    .order("ts", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  const actorIds = [...new Set((data ?? []).map((r) => r.actor).filter((x): x is string => !!x))];
  const names = new Map<string, string>();
  if (actorIds.length) {
    const { data: profiles } = await supabase.from("profiles").select("id, full_name, email").in("id", actorIds);
    for (const p of profiles ?? []) names.set(p.id, p.full_name || p.email);
  }
  return (data ?? []).map((r) => ({
    id: r.id,
    ts: r.ts,
    actor: r.actor,
    actorName: r.actor ? (names.get(r.actor) ?? "Unknown") : "System",
    via: r.via,
    action: r.action,
    detail: r.detail,
  }));
}

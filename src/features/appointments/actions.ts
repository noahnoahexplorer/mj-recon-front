"use server";

import { refresh } from "next/cache";

import { can, canSetDocRefs, canSetRemarks } from "@/features/auth/permissions";
import { getSessionUser } from "@/features/auth/session";
import { getCatalog, getEngineSettings } from "@/features/reference/engine";
import { describeError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/utils";
import { addDays, endOfMonth, isIsoDate, startOfMonth } from "@/lib/dates";
import { countByDay, getAppointment, getAppointmentTimeline, listAppointments, type TimelineEntry } from "./queries";
import { draftSchema, draftsSchema, draftToRow, maskIdsInText } from "./save";
import { APPT_STATUSES, type Appointment, type ApptDraft, type ApptStatus } from "./types";

const SIGNED_OUT = "Your session has ended. Please sign in again.";

/** One appointment, fresh from the database (the sheet that opens from anywhere uses this). */
export async function getAppointmentAction(id: number): Promise<ActionResult<Appointment>> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!Number.isInteger(id) || id <= 0) return fail("Unknown appointment.");
  try {
    const appt = await getAppointment(id);
    return appt ? ok(appt) : fail("That appointment no longer exists.");
  } catch {
    return fail("Couldn't load that appointment.");
  }
}

/** The appointments of one day (the home screen's day panel follows the day being booked). */
export async function listDayAction(date: string): Promise<ActionResult<Appointment[]>> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!isIsoDate(date)) return fail("Unknown date.");
  try {
    return ok(await listAppointments(date, date));
  } catch {
    return fail("Couldn't load that day.");
  }
}

function via(value: unknown): "human" | "ai" {
  return value === "ai" ? "ai" : "human";
}

/**
 * Save one or more new appointments (typed by hand or read by Claude and confirmed by staff).
 * `source` records which: "ai" rows stay distinguishable from human-keyed ones in the audit log.
 */
export async function saveAppointmentsAction(
  drafts: ApptDraft[],
  source: "human" | "ai",
): Promise<ActionResult<{ ids: number[]; dates: string[] }>> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "key")) return fail("Your role can't key in appointments.");

  const parsed = draftsSchema.safeParse(drafts);
  if (!parsed.success) return fail("Some fields are not valid. Check the appointments and try again.");

  const [catalog, settings] = await Promise.all([getCatalog(), getEngineSettings()]);
  const rows = [];
  for (const [i, d] of parsed.data.entries()) {
    const { row, problems } = draftToRow(d as ApptDraft, catalog, settings, { refsFromPackage: true });
    if (problems.length) {
      const who = d.customerName || `appointment ${i + 1}`;
      return fail(`${who}: add the ${problems.join(" and ")} first.`);
    }
    rows.push(row);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_appointments", {
    p_appts: rows as never,
    p_via: via(source),
  });
  if (error) return fail(describeError(error, "create_appointments"));
  refresh();
  return ok({ ids: (data ?? []) as number[], dates: [...new Set(parsed.data.map((d) => d.date as string))] });
}

export async function updateAppointmentAction(
  id: number,
  draft: ApptDraft,
  source: "human" | "ai" = "human",
): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "key")) return fail("Your role can't edit appointments.");

  const parsed = draftSchema.safeParse(draft);
  if (!parsed.success || !Number.isInteger(id)) return fail("Some fields are not valid. Check the form and try again.");

  const [catalog, settings] = await Promise.all([getCatalog(), getEngineSettings()]);
  const { row, problems } = draftToRow(parsed.data as ApptDraft, catalog, settings);
  if (problems.length) return fail(`Add the ${problems.join(" and ")} first.`);
  // An edit never rewrites the original message text.
  delete row.raw_text;

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_appointment", {
    p_id: id,
    p_appt: row as never,
    p_via: via(source),
  });
  if (error) return fail(describeError(error, "update_appointment"));
  refresh();
  return ok();
}

export async function setStatusAction(
  id: number,
  status: ApptStatus,
  source: "human" | "ai" = "human",
): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "status")) return fail("Your role can't change appointment status.");
  if (!APPT_STATUSES.includes(status) || !Number.isInteger(id)) return fail("Unknown status.");

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_appointment_status", { p_id: id, p_status: status, p_via: via(source) });
  if (error) return fail(describeError(error, "set_appointment_status"));
  refresh();
  return ok();
}

/**
 * Save the remark of one appointment on its own (the schedule's quick panel and list). An
 * NRIC-looking number typed into it is stored masked, like in every other free text.
 */
export async function setRemarksAction(id: number, remarks: string): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!canSetRemarks(user)) return fail("Your role can't add remarks to appointments.");
  if (!Number.isInteger(id) || id <= 0 || typeof remarks !== "string") return fail("Unknown appointment.");
  if (remarks.length > 1000) return fail("A remark can be up to 1000 characters.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_appointment_remarks", { p_id: id, p_remarks: maskIdsInText(remarks) });
  if (error) return fail(describeError(error, "set_appointment_remarks"));
  refresh();
  return ok();
}

/** Soft delete (for entries keyed by mistake). Can be undone with restoreAppointmentAction. */
export async function deleteAppointmentAction(id: number): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "key")) return fail("Your role can't delete appointments.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_appointment", { p_id: id });
  if (error) return fail(describeError(error, "delete_appointment"));
  refresh();
  return ok();
}

export async function restoreAppointmentAction(id: number): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "key")) return fail("Your role can't restore appointments.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("restore_appointment", { p_id: id });
  if (error) return fail(describeError(error, "restore_appointment"));
  refresh();
  return ok();
}

/** CS records the DO number(s) on an appointment after issuing the DO. */
export async function setDocRefsAction(id: number, refs: string[]): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!canSetDocRefs(user)) return fail("Your role can't record DO numbers.");
  if (!Array.isArray(refs) || refs.length > 20 || refs.some((r) => typeof r !== "string" || r.length > 60)) {
    return fail("Those document numbers are not valid.");
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_doc_refs", { p_id: id, p_doc_refs: refs });
  if (error) return fail(describeError(error, "set_doc_refs"));
  refresh();
  return ok();
}

/** Full NRIC / passport of one appointment. Allowed for MJ and admin; the database logs every call. */
export async function revealNricAction(id: number): Promise<ActionResult<string>> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "key")) return fail("Your role can't view the full NRIC.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("reveal_nric", { p_id: id });
  if (error) return fail(describeError(error, "reveal_nric"));
  return ok(data ?? "");
}

/** Appointment counts per day around one month, for the calendar's busy-day dots. */
export async function countsForMonthAction(monthStart: string): Promise<ActionResult<Record<string, number>>> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!isIsoDate(monthStart)) return fail("Unknown month.");
  try {
    return ok(await countByDay(addDays(startOfMonth(monthStart), -7), addDays(endOfMonth(monthStart), 7)));
  } catch {
    return fail("Couldn't load the calendar.");
  }
}

export async function loadTimelineAction(id: number): Promise<ActionResult<TimelineEntry[]>> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  try {
    return ok(await getAppointmentTimeline(id));
  } catch {
    return fail("Couldn't load the history.");
  }
}

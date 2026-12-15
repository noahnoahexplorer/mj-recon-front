"use server";

import { appointmentToDraft } from "@/features/appointments/draft";
import { listAppointments, getAppointment } from "@/features/appointments/queries";
import { draftsSchema } from "@/features/appointments/save";
import type { Appointment, ApptDraft } from "@/features/appointments/types";
import { can } from "@/features/auth/permissions";
import { getSessionUser } from "@/features/auth/session";
import { getCatalog, getEngineSettings } from "@/features/reference/engine";
import { AIError } from "@/lib/ai/client";
import { addDays, isIsoDate, todayIso, type IsoDate } from "@/lib/dates";
import { nameKey, nameScore, nameVariants } from "@/lib/engine";
import { fail, ok, type ActionResult } from "@/lib/utils";
import { applyCorrection, parseMessage } from "./intake";
import type { EditProposal, IntakeResult, StatusProposal } from "./types";

const SIGNED_OUT = "Your session has ended. Please sign in again.";
const MAX_MESSAGE = 12_000;

/** Appointments in a date range whose customer matches a (partial / fuzzy) name. */
async function findByName(name: string, start: IsoDate, end: IsoDate): Promise<Appointment[]> {
  const keys = nameVariants(name);
  const q = nameKey(name);
  if (!q) return [];
  const pool = await listAppointments(start, end);
  return pool
    .map((a) => ({ a, score: nameScore(keys, nameVariants(a.customerName, a.altNames)) }))
    .filter(({ a, score }) => score >= 80 || nameKey(a.customerName).includes(q))
    .sort((x, y) => y.score - x.score || y.a.date.localeCompare(x.a.date))
    .map(({ a }) => a);
}

/**
 * Read one message with Claude and say what it is: new appointments (as drafts to review), a
 * status change (as proposals to confirm), a question, or something else. Nothing is saved here.
 *
 * `defaultDate`: the day the user is looking at. Used only when the message states no date.
 */
export async function intakeAction(text: string, defaultDate?: string): Promise<ActionResult<IntakeResult>> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  const message = (text ?? "").trim();
  if (!message) return fail("Type or paste a message first.");
  if (message.length > MAX_MESSAGE) return fail("That message is very long. Please split it into smaller parts.");

  const today = todayIso();
  try {
    const [catalog, settings] = await Promise.all([getCatalog(), getEngineSettings()]);
    const parsed = await parseMessage(message, { catalog, settings, today, role: user.role });

    if (parsed.intent === "question" || (parsed.intent === "other" && parsed.question)) {
      return ok({ kind: "question", question: parsed.question || message });
    }

    if (parsed.intent === "update_status" && parsed.statusUpdates.length) {
      if (!can(user, "status")) return ok({ kind: "reply", text: "Your role can't change appointment status." });
      const proposals: StatusProposal[] = [];
      for (const u of parsed.statusUpdates.slice(0, 10)) {
        let candidates: Appointment[] = [];
        if (u.appointmentId) {
          const a = await getAppointment(u.appointmentId);
          if (a) candidates = [a];
        } else if (u.customerName) {
          // No date in the message: look a week back and one day ahead, like the bot did.
          candidates = await findByName(u.customerName, u.date ?? addDays(today, -7), u.date ?? addDays(today, 1));
        }
        proposals.push({
          status: u.status,
          query: u.appointmentId ? `#${u.appointmentId}` : (u.customerName ?? ""),
          candidates: candidates.slice(0, 3),
        });
      }
      return ok({ kind: "status", proposals });
    }

    if (parsed.intent === "edit_appointment") {
      if (!can(user, "key")) return ok({ kind: "reply", text: "Your role can't edit appointments." });
      const proposals: EditProposal[] = [];
      for (const e of parsed.edits.slice(0, 5)) {
        let candidates: Appointment[] = [];
        if (e.appointmentId) {
          const a = await getAppointment(e.appointmentId);
          if (a) candidates = [a];
        } else if (e.customerName) {
          // No date in the message: a change is usually about a booking that is still to come.
          candidates = await findByName(e.customerName, e.date ?? addDays(today, -2), e.date ?? addDays(today, 45));
        }
        candidates = candidates.slice(0, 4);
        let proposed: ApptDraft | null = null;
        if (candidates.length === 1) {
          // One clear target: apply the change to a copy now, so the person only has to confirm it.
          const target = candidates[0];
          try {
            const [next] = await applyCorrection([appointmentToDraft(target)], e.change, { catalog, settings, today });
            if (next) proposed = { ...next, id: target.id, key: `a${target.id}` };
          } catch (error) {
            if (!(error instanceof AIError)) throw error;
          }
        }
        proposals.push({
          query: e.appointmentId ? `#${e.appointmentId}` : (e.customerName ?? ""),
          change: e.change,
          candidates,
          proposed,
        });
      }
      return ok({ kind: "edits", proposals });
    }

    if (parsed.intent !== "create_appointments" || parsed.drafts.length === 0) {
      return ok({
        kind: "reply",
        text:
          parsed.reply ||
          "I couldn't find a booking in that. Try “Alice Tan 9.15am cholesterol drip, Dr Tong, VIP 3”, or ask me about the schedule.",
      });
    }
    if (!can(user, "key")) return ok({ kind: "reply", text: "Your role can't key in appointments." });

    const fallbackDate = isIsoDate(defaultDate) ? defaultDate : null;
    const drafts = parsed.drafts.map((d) => (d.date || !fallbackDate ? d : { ...d, date: fallbackDate, dateAssumed: true }));
    return ok({ kind: "drafts", drafts });
  } catch (error) {
    if (error instanceof AIError) return fail(error.message);
    console.error("[intake]", error);
    return fail("Something went wrong while reading that message. Nothing was saved.");
  }
}

/** Apply a plain-language correction to drafts ("2: time 3pm", "add NAD"). Nothing is saved here. */
export async function refineDraftsAction(drafts: ApptDraft[], instruction: string): Promise<ActionResult<ApptDraft[]>> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "key")) return fail("Your role can't edit appointments.");
  const text = (instruction ?? "").trim();
  if (!text) return fail("Say what to change first.");
  if (text.length > 2000) return fail("That instruction is too long.");

  const parsed = draftsSchema.safeParse(drafts);
  if (!parsed.success) return fail("These drafts can't be read. Start again from the message.");

  try {
    const [catalog, settings] = await Promise.all([getCatalog(), getEngineSettings()]);
    const next = await applyCorrection(parsed.data as ApptDraft[], text, { catalog, settings, today: todayIso() });
    return ok(next);
  } catch (error) {
    if (error instanceof AIError) return fail(error.message);
    console.error("[refine]", error);
    return fail("Something went wrong while applying that change. The drafts are unchanged.");
  }
}

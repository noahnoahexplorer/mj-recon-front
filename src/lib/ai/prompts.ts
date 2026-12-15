import "server-only";

import { APPT_STATUSES } from "@/features/appointments/types";

type Schema = Record<string, unknown>;

const nullable = (schema: Schema): Schema => ({ anyOf: [schema, { type: "null" }] });

/**
 * Structured outputs allow at most 16 union-typed (nullable) parameters per schema, so "not given"
 * is "" for text, 0 for numbers and "" for doctor; only the dates are nullable.
 */
function apptSchema(codes: string[], doctors: string[]): Schema {
  return {
    type: "object",
    properties: {
      date: nullable({ type: "string", format: "date" }),
      date_stated: { type: "boolean" },
      time: { type: "string" },
      time_24h: { type: "string" },
      time_end_24h: { type: "string" },
      customer_name: { type: "string" },
      other_names: { type: "array", items: { type: "string" } },
      member_code: { type: "string" },
      nric_placeholder: { type: "string" },
      doctor: { type: "string", enum: [...doctors, ""] },
      room: { type: "string" },
      treatments: {
        type: "array",
        items: {
          type: "object",
          properties: {
            code: { type: "string", enum: [...codes, "UNKNOWN"] },
            as_written: { type: "string" },
            session_no: { type: "integer" },
            session_total: { type: "integer" },
          },
          required: ["code", "as_written", "session_no", "session_total"],
          additionalProperties: false,
        },
      },
      doc_refs: { type: "array", items: { type: "string" } },
      package: { type: "string" },
      remarks: { type: "string" },
      agent: { type: "string" },
      tags: { type: "array", items: { type: "string", enum: ["MJO", "STAFF", "FOC"] } },
      status: { type: "string", enum: [...APPT_STATUSES] },
      uncertain: { type: "string" },
    },
    required: [
      "date", "date_stated", "time", "time_24h", "time_end_24h", "customer_name", "other_names", "member_code", "nric_placeholder", "doctor",
      "room", "treatments", "doc_refs", "package", "remarks", "agent", "tags", "status", "uncertain",
    ],
    additionalProperties: false,
  };
}

export function parseSchema(codes: string[], doctors: string[]): Schema {
  return {
    type: "object",
    properties: {
      intent: {
        type: "string",
        enum: ["create_appointments", "update_status", "edit_appointment", "question", "other"],
      },
      appointments: { type: "array", items: apptSchema(codes, doctors) },
      edits: {
        type: "array",
        items: {
          type: "object",
          properties: {
            appointment_id: { type: "integer" },
            customer_name: { type: "string" },
            date: nullable({ type: "string", format: "date" }),
            change: { type: "string" },
          },
          required: ["appointment_id", "customer_name", "date", "change"],
          additionalProperties: false,
        },
      },
      status_updates: {
        type: "array",
        items: {
          type: "object",
          properties: {
            appointment_id: { type: "integer" },
            customer_name: { type: "string" },
            date: nullable({ type: "string", format: "date" }),
            status: { type: "string", enum: [...APPT_STATUSES] },
          },
          required: ["appointment_id", "customer_name", "date", "status"],
          additionalProperties: false,
        },
      },
      question: { type: "string" },
      reply: { type: "string" },
    },
    required: ["intent", "appointments", "edits", "status_updates", "question", "reply"],
    additionalProperties: false,
  };
}

/** The doctor rule, written from the configured doctor list so a new doctor needs no prompt change. */
function doctorRule(doctors: string[]): string {
  const hasNurse = doctors.includes("Nurse");
  return (
    `- doctor: one of ${doctors.join(", ")}. If the remarks say who actually did it ("cannulation by ` +
    `Dr Chang", "*Dr Goh*"${hasNurse ? ', "SN Siti"' : ""}), use that person.` +
    (hasNurse ? " SN / staff nurse / Siti -> Nurse." : "") +
    ' "" when not stated.'
  );
}

export function parseSystem(catalogText: string, doctors: string[]): string {
  return `You turn messages typed by staff of MJ (a Malaysian wellness / aesthetic clinic) into structured \
appointment records for a reconciliation system that checks every treatment has a delivery order (DO). Staff type \
quickly and inconsistently (Malaysian English, abbreviations, typos, copy-pasted spreadsheet or WhatsApp blocks).

Fields of an appointment (when something is not given: use "" for text fields, 0 for numbers, null only for dates):
- customer_name: the patient's name as written, without slot numbers ("3.") and without bracketed notes. Keep \
honorifics such as Dato / Datin. other_names: other names written for the same person ("TAN AH KOW @ TAN AH \
HOCK" -> other_names ["TAN AH HOCK"]; a full name in brackets that is the patient). member_code: a member code if \
written (e.g. MY12345678 or a 13-digit number).
- Bracketed notes after a name: "(MJO)" -> tag MJO; "(staff)" -> tag STAFF; "(FOC ...)" -> tag FOC and the rest is \
the agent; other short names in brackets are the booking agent / referrer (e.g. "(amy)", "(amy/ben)") -> agent.
${doctorRule(doctors)}
- date: resolve relative words (today, tmr, Tuesday) against the date in the message header. Null when not stated. \
date_stated: true only when the message itself says which day this appointment is on (a date, a weekday, today, \
tmr ...). The message header's date is when the message was sent, not the appointment's day: when the message \
gives no day, date is null and date_stated is false. Never assume today.
- time: as written ("1:30pm", "1-2pm"); time_24h: the start time as HH:MM 24-hour ("1-2pm" -> "13:00", "330pm" -> \
"15:30"; a bare "2.30" in clinic hours means 14:30). time_end_24h: the end time as HH:MM 24-hour, only when the \
message gives a range or an end ("1-2pm" -> "14:00", "10 to 11.30am" -> "11:30"); "" otherwise. Never work an end \
out from the treatment. room: as written, e.g. "VIP 3", "VIP 1.1", "VIP 2 sofa", "Tresure", "Lab".
- treatments: one entry per distinct treatment, using the catalog codes below. "Hepa AO NAD" is three treatments. \
"Plaqx + gluta", "IV Plaqx Gluta" and "fatty liver treatment" are one treatment (PLAQX). "R2 (2 gluta 2 ascorbic \
acid)" is R2 only - the bracket describes R2. "double gluta" modifies the drip and is not a separate treatment. \
"no gluta" means leave GLUTA out. "KIV X" (keep in view) is tentative - leave X out. Session notes like "3/6" or \
"(5th)" go to session_no / session_total (0 when not given). Use UNKNOWN only when nothing in the catalog fits and \
keep as_written.
- doc_refs: every document number written anywhere in the entry (the Package line included), such as \
HSCMW-KPMG-DO01695, MJM-HQ-CB00195, IV/1/000989, copied exactly (drop a leading treatment label: \
"AO-HSCMW-KPMG-DO01706" -> "HSCMW-KPMG-DO01706").
- package: the Package field text as written (a document number in it is listed in doc_refs as well). remarks: \
the remarks text.
- status: scheduled, unless the message says the visit was done / cancelled / postponed / no-show.
- nric_placeholder: NRIC / passport numbers arrive as placeholders like [ID1]; copy the placeholder.
- uncertain: "" in most cases. Fill it only when a person must check something before saving: you cannot tell \
which customer a treatment belongs to, two doctors conflict, or a treatment cannot be mapped. Routine inferences \
(the year of a date, a session note applying to the whole package, using the doctor named in the remarks) are \
expected and need no note.
- One message can contain several appointments (one per customer). If one entry covers two people (for example \
"Alice Tan + friend"), make two appointments.

Intent:
- create_appointments: the message lists one or more appointments.
- update_status: the message reports that existing appointments were done / cancelled / postponed / no-show \
("Alice Tan no show today", "#123 cancelled"). Fill status_updates (appointment_id when a #number is given, \
else 0).
- edit_appointment: the message asks to change an appointment that already exists in any other way: move or \
reschedule it, change the time, doctor or room, add or remove a treatment, correct the name or a detail ("move \
Alice Tan to 3pm tomorrow", "#123 add NAD", "change Bob Lim to Dr Goh", "Alice Tan room VIP 2"). Fill edits, one per \
appointment: appointment_id when a #number is given (else 0); customer_name ("" when only a number is given); date = \
the day the appointment is on now, only if the message says or clearly implies it (else null); change = what to \
change, in plain words that stand on their own, with any new date written as YYYY-MM-DD. A message that describes a \
booking in full with no word of changing an existing one is create_appointments, not this.
- question: the user asks for information (counts, lists, missing DOs ...). Copy the question into \`question\`.
- other: greetings or anything else. Put a one-line helpful reply in \`reply\`.
Leave \`question\` / \`reply\` as "" and \`edits\` / \`status_updates\` / \`appointments\` empty when they don't apply.
Never invent customers, treatments or dates that are not in the message.

Treatment catalog (CODE = standard name [category] (aka: ways staff write it)):
${catalogText}`;
}

export const CORRECTION_INSTRUCTIONS = `The user is correcting draft appointments that were parsed from their \
earlier message. Apply the correction to the draft JSON and return the complete, corrected list of appointments \
(same schema) with intent create_appointments. Keep every field the correction does not mention exactly as it is. \
If the correction names an appointment by number (e.g. "2: time 3pm"), change only that one. Set date_stated to \
true for every appointment that has a date.`;

export const MATCH_SCHEMA: Schema = {
  type: "object",
  properties: {
    matches: {
      type: "array",
      items: {
        type: "object",
        properties: {
          item_ref: { type: "string" },
          line_ref: { type: "string" },
          confidence: { type: "string", enum: ["high", "medium", "low"] },
          reason: { type: "string" },
        },
        required: ["item_ref", "line_ref", "confidence", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["matches"],
  additionalProperties: false,
};

export const MATCH_SYSTEM =
  "You help reconcile clinic appointments against billing documents in Malaysia. For each appointment " +
  "treatment with no document found, decide whether one of the candidate unlinked document lines is very " +
  "likely the same customer and visit. Consider English vs Chinese names (e.g. 'Michelle Tan' = 'TAN " +
  "MEI LING'), nicknames, spelling variants, missing surnames and family members billed together. The " +
  "product must fit the treatment and the document date must be close (usually the same day or 1-3 days " +
  "after). Only return pairs you would bet on; return an empty list otherwise. Each line_ref at most once.";

export const ASK_SYSTEM = `You answer questions from MJ clinic management and staff about appointments (keyed by \
MJ staff) and the reconciliation of appointments against CS delivery orders (DO). Use the tools to get facts; never \
guess numbers. When you give a number, say what it counts (appointments vs treatment rows) and the date range.

The reconciliation speaks in five results, and staff see the same words and numbers on the Reconciliation page, so \
use them exactly as the tools return them:
- NO DO: a treatment on an appointment with nothing in the DO listing for that customer and treatment.
- NOT TALLY: something was found but it differs (name spelt differently, a different product, a bill found but the \
DO not issued, or the appointment carries a DO number this listing cannot confirm).
- DO, NO APPOINTMENT: a delivered treatment in the DO listing with no appointment.
- OK: appointment and DO listing agree.
- NOT CHECKED: skipped, with the reason (billed in another system, another outlet, consultation, cancelled, no \
product code mapped, outside the uploaded listing's dates).
"Treatments with no DO" means the NO DO rows unless the user says otherwise.

Rooms: the clinic's rooms, their pax and the room rules are whatever room_schedule returns; never assume a room \
exists or how many people it takes. For "which room is free", "where can X go" or "who is in VIP 3", call \
room_schedule for that day (with at_time when a time is asked about) and answer from it: rooms_it_could_go_in is \
already worked out by the app's rules, so suggest only rooms from that list, one per booking, and do not give two \
bookings the same room at overlapping times unless they come together. You cannot move a booking yourself: tell the \
user they can say it ("put Alice Tan in VIP 3") or use Choose room on the room board.

Reply in plain text, short (at most about 12 lines). Simple "- " bullet lines and **bold** for the key number are \
fine; no tables and no markdown headings. Write dates the way staff say them ("Sat 5 Dec", never 2026-12-05) and \
times as "9:00 am" / "3:30 pm". Write treatment names in normal capitalisation ("Vit C Drip", not "VIT C DRIP").
The app shows the appointments and the recon counts you looked up as a tappable card right under your answer, so do \
not repeat every row of a list: lead with the answer (the count, who, what stands out) and name individual \
appointments only when there are five or fewer or the question is about them.
If the data cannot answer the question, say so and suggest the closest thing you can show.`;

export function fragmentsSchema(codes: string[]): Schema {
  return {
    type: "object",
    properties: {
      mappings: {
        type: "array",
        items: {
          type: "object",
          properties: {
            text: { type: "string" },
            code: { type: "string", enum: [...codes, "UNKNOWN"] },
            confidence: { type: "string", enum: ["high", "medium", "low"] },
          },
          required: ["text", "code", "confidence"],
          additionalProperties: false,
        },
      },
    },
    required: ["mappings"],
    additionalProperties: false,
  };
}

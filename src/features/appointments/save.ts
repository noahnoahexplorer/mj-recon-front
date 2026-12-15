import "server-only";

import { z } from "zod";

import {
  cleanSpaces,
  findDocRefs,
  maskId,
  nameKey,
  NRIC_RE,
  parseRoom,
  type Catalog,
  type EngineSettings,
} from "@/lib/engine";
import { finalizeDraft } from "./draft";
import { APPT_STATUSES, TAGS, type ApptDraft } from "./types";

const text = (max: number) => z.string().max(max).default("");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const itemSchema = z.object({
  code: z.string().max(40).nullable(),
  raw: text(200),
  sessionNo: z.number().int().min(1).max(999).nullable().default(null),
  sessionTotal: z.number().int().min(1).max(999).nullable().default(null),
  fromRemarks: z.boolean().optional(),
  note: z.string().max(300).optional(),
});

/** What the browser may send when saving an appointment. Everything is re-checked here. */
export const draftSchema = z.object({
  key: z.string().max(60).default(""),
  id: z.number().int().positive().optional(),
  date: isoDate.nullable(),
  timeText: text(40),
  timeStart: hhmm.nullable().default(null),
  timeEnd: hhmm.nullable().default(null),
  customerName: text(160),
  altNames: z.array(z.string().max(160)).max(10).default([]),
  nric: z.string().max(40).optional(),
  nricMasked: text(40),
  memberCode: text(40),
  doctor: z.string().max(60).nullable().default(null),
  listDoctor: z.string().max(60).nullable().default(null),
  room: text(60),
  groupWith: z.number().int().positive().nullable().optional(),
  roomStaff: text(60),
  agent: text(120),
  tags: z.array(z.string().max(20)).max(10).default([]),
  docRefs: z.array(z.string().max(60)).max(20).default([]),
  packageText: text(300),
  remarks: text(1000),
  status: z.enum(APPT_STATUSES).default("scheduled"),
  items: z.array(itemSchema).max(30).default([]),
  reviewNotes: z.array(z.string().max(400)).max(20).default([]),
  needsReview: z.boolean().default(false),
  rawText: text(8000),
});

export const draftsSchema = z.array(draftSchema).min(1).max(40);

/** NRIC-looking numbers in free text are stored masked; the full value lives only in `nric`. */
export function maskIdsInText(value: string): string {
  return NRIC_RE.sub((m) => maskId(m[0]), value);
}

export type ApptRowJson = Record<string, unknown>;

/**
 * A validated draft -> the JSON the database write functions take. Normalises names, rooms and
 * document numbers the same way the Telegram bot did, and recomputes the review flags.
 */
export function draftToRow(
  input: ApptDraft,
  catalog: Catalog,
  settings: EngineSettings,
  /**
   * `refsFromPackage`: a new booking. A document number written in Package is recorded as its DO number, the
   * way the sheet reader does. Left off for edits, so a number CS removed stays removed.
   */
  opts: { refsFromPackage?: boolean } = {},
): { row: ApptRowJson; problems: string[] } {
  const problems: string[] = [];
  const doctors = new Set(settings.doctors);

  // Treatment codes must exist in the catalog; anything else is kept as text and flagged.
  const checked: ApptDraft = {
    ...input,
    customerName: cleanSpaces(input.customerName),
    items: input.items.map((it) => ({
      ...it,
      raw: cleanSpaces(it.raw) || (it.code ? catalog.name(it.code) : ""),
      code: it.code && catalog.get(it.code) ? it.code : null,
    })),
    tags: [...new Set(input.tags.map((t) => t.toUpperCase()))].filter((t) => (TAGS as readonly string[]).includes(t)).sort(),
  };
  const draft = finalizeDraft(checked);

  if (!draft.date) problems.push("date");
  if (!draft.customerName || draft.customerName === "(no name)") problems.push("customer name");
  const doctor = draft.doctor && doctors.has(draft.doctor) ? draft.doctor : null;
  if (!doctor) problems.push("doctor");
  const listDoctor = draft.listDoctor && doctors.has(draft.listDoctor) ? draft.listDoctor : doctor;

  const room = parseRoom(draft.room);
  const refs: string[] = [];
  const addRefs = (found: string[]) => {
    for (const x of found) if (x && !refs.includes(x)) refs.push(x);
  };
  for (const r of draft.docRefs) {
    const found = findDocRefs(r, settings.homeDocPrefixes);
    addRefs(found.length ? found : [cleanSpaces(r).toUpperCase()]);
  }
  if (opts.refsFromPackage) addRefs(findDocRefs(draft.packageText, settings.homeDocPrefixes));

  const row: ApptRowJson = {
    appt_date: draft.date,
    time_text: cleanSpaces(draft.timeText) || draft.timeStart || "",
    time_start: draft.timeStart,
    // Always sent, so clearing the end time in the form clears it in the database too.
    time_end: draft.timeStart ? draft.timeEnd : null,
    customer_name: draft.customerName,
    customer_key: nameKey(draft.customerName),
    alt_names: draft.altNames.map((n) => cleanSpaces(n)).filter(Boolean),
    member_code: cleanSpaces(draft.memberCode).toUpperCase(),
    doctor,
    list_doctor: listDoctor,
    room: room.room,
    room_staff: room.staff || cleanSpaces(draft.roomStaff),
    agent: cleanSpaces(draft.agent),
    tags: draft.tags,
    doc_refs: refs,
    package_text: cleanSpaces(draft.packageText),
    treatment_text: draft.items.map((i) => i.raw).filter(Boolean).join(", "),
    remarks: cleanSpaces(draft.remarks),
    status: room.status ?? draft.status,
    needs_review: draft.needsReview,
    review_notes: draft.reviewNotes,
    items: draft.items.map((i) => ({
      treatment_code: i.code,
      raw_text: i.raw,
      session_no: i.sessionNo,
      session_total: i.sessionTotal,
      from_remarks: i.fromRemarks ?? false,
      note: i.note ?? "",
    })),
  };
  // The full NRIC is only sent when staff typed one; otherwise the stored value is kept.
  if (typeof draft.nric === "string") {
    const nric = cleanSpaces(draft.nric);
    row.nric = nric;
    row.nric_masked = maskId(nric);
  }
  if (draft.rawText) row.raw_text = maskIdsInText(draft.rawText);
  // "Comes with" another booking: the database puts the two in one group before it checks the room.
  if (draft.groupWith) row.group_with = draft.groupWith;
  return { row, problems };
}

import type { IsoDate } from "@/lib/dates";
import type { Appointment, ApptDraft, ApptDraftItem } from "./types";

let seq = 0;
/** A key for React lists; unique within this browser session. */
export function draftKey() {
  seq += 1;
  return `d${Date.now().toString(36)}${seq}`;
}

export function emptyDraft(init: Partial<ApptDraft> = {}): ApptDraft {
  return {
    key: draftKey(),
    date: null,
    timeText: "",
    timeStart: null,
    timeEnd: null,
    customerName: "",
    altNames: [],
    nricMasked: "",
    memberCode: "",
    doctor: null,
    listDoctor: null,
    room: "",
    roomStaff: "",
    agent: "",
    tags: [],
    docRefs: [],
    packageText: "",
    remarks: "",
    status: "scheduled",
    items: [],
    reviewNotes: [],
    needsReview: false,
    rawText: "",
    ...init,
  };
}

export function appointmentToDraft(a: Appointment): ApptDraft {
  return {
    key: `a${a.id}`,
    id: a.id,
    date: a.date,
    timeText: a.timeText,
    timeStart: a.timeStart,
    timeEnd: a.timeEnd,
    customerName: a.customerName,
    altNames: a.altNames,
    nricMasked: a.nricMasked,
    memberCode: a.memberCode,
    doctor: a.doctor,
    listDoctor: a.listDoctor,
    room: a.room,
    groupId: a.groupId,
    roomStaff: a.roomStaff,
    agent: a.agent,
    tags: a.tags,
    docRefs: a.docRefs,
    packageText: a.packageText,
    remarks: a.remarks,
    status: a.status,
    items: a.items.map((i) => ({
      code: i.code,
      raw: i.raw,
      sessionNo: i.sessionNo,
      sessionTotal: i.sessionTotal,
      fromRemarks: i.fromRemarks,
      note: i.note,
    })),
    reviewNotes: a.reviewNotes,
    needsReview: a.needsReview,
    rawText: a.rawText,
  };
}

const AI_NOTE = "AI note:";

/**
 * Recompute the "please check" flags of a draft after any change. Same rules as the Telegram
 * bot's intake: duplicates of a treatment collapse, and gaps a person must fix are listed.
 * Notes from Claude ("AI note: ...") are kept as information.
 */
export function finalizeDraft(draft: ApptDraft): ApptDraft {
  const notes = draft.reviewNotes.filter((n) => n.startsWith(AI_NOTE));
  const seen = new Set<string>();
  const items: ApptDraftItem[] = [];
  for (const it of draft.items) {
    if (it.code) {
      if (seen.has(it.code)) continue;
      seen.add(it.code);
    }
    items.push(it);
  }
  let needsReview = false;
  const add = (note: string) => {
    needsReview = true;
    if (!notes.includes(note)) notes.push(note);
  };
  const unknown = items.filter((i) => !i.code).map((i) => i.raw || "?");
  if (unknown.length) add(`Unrecognised treatment: ${unknown.join(", ")}`);
  if (items.length === 0) add("No treatment recorded");
  const name = draft.customerName.trim();
  if (!name || name === "(no name)") {
    add("No customer name");
  } else if (/\bfriend\b/i.test(name)) {
    add("Customer not named (friend of another customer) - add the real name");
  }
  return {
    ...draft,
    items,
    reviewNotes: notes,
    needsReview,
    listDoctor: draft.listDoctor ?? draft.doctor,
  };
}

/** What still blocks saving (the database needs a date; the board needs a doctor column). */
export function draftBlockers(draft: ApptDraft): string[] {
  const out: string[] = [];
  if (!draft.customerName.trim() || draft.customerName.trim() === "(no name)") out.push("customer name");
  if (!draft.date) out.push("date");
  if (!draft.doctor) out.push("doctor");
  return out;
}

export function sessionLabel(item: { sessionNo: number | null; sessionTotal: number | null }): string {
  if (item.sessionNo && item.sessionTotal) return `${item.sessionNo}/${item.sessionTotal}`;
  if (item.sessionNo) return `#${item.sessionNo}`;
  return "";
}

export function nextDays(today: IsoDate, count: number, addDays: (d: IsoDate, n: number) => IsoDate): IsoDate[] {
  return Array.from({ length: count }, (_, i) => addDays(today, i));
}

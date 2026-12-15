import "server-only";

import { draftKey, emptyDraft, finalizeDraft } from "@/features/appointments/draft";
import { APPT_STATUSES, type ApptDraft, type ApptDraftItem, type ApptStatus } from "@/features/appointments/types";
import { AIError, aiModel, jsonCall, type Effort } from "@/lib/ai/client";
import { CORRECTION_INSTRUCTIONS, parseSchema, parseSystem } from "@/lib/ai/prompts";
import { redactIds } from "@/lib/ai/redact";
import { formatWeekdayLong, type IsoDate } from "@/lib/dates";
import {
  cleanSpaces,
  findDocRefs,
  maskId,
  nameKey,
  parseRoom,
  type Catalog,
  type EngineSettings,
} from "@/lib/engine";
import { serverEnv } from "@/lib/env";

/**
 * Claude is the only reader of typed messages (same rule as the Telegram bot): there is no
 * rule-based fallback. If Claude is unreachable these functions throw AIError and nothing is
 * saved. The app only validates Claude's result (codes must exist in the catalog, the doctor must
 * be on the list) and flags gaps for a person to check.
 */

type AiTreatment = { code?: string; as_written?: string; session_no?: number; session_total?: number };

type AiAppt = {
  date?: string | null;
  /** The message itself said which day (so the date is not a guess). */
  date_stated?: boolean;
  time?: string;
  time_24h?: string;
  time_end_24h?: string;
  customer_name?: string;
  other_names?: string[];
  member_code?: string;
  nric_placeholder?: string;
  doctor?: string;
  room?: string;
  treatments?: AiTreatment[];
  doc_refs?: string[];
  package?: string;
  remarks?: string;
  agent?: string;
  tags?: string[];
  status?: string;
  uncertain?: string;
};

type AiStatusUpdate = { appointment_id?: number; customer_name?: string; date?: string | null; status?: string };

type AiEdit = { appointment_id?: number; customer_name?: string; date?: string | null; change?: string };

type AiParse = {
  intent?: string;
  appointments?: AiAppt[];
  edits?: AiEdit[];
  status_updates?: AiStatusUpdate[];
  question?: string;
  reply?: string;
};

export type ParsedMessage = {
  intent: "create_appointments" | "update_status" | "edit_appointment" | "question" | "other";
  drafts: ApptDraft[];
  statusUpdates: { appointmentId: number | null; customerName: string | null; date: IsoDate | null; status: ApptStatus }[];
  /** Changes asked for on existing appointments ("move Alice Tan to 3pm"). */
  edits: { appointmentId: number | null; customerName: string | null; date: IsoDate | null; change: string }[];
  question: string | null;
  reply: string | null;
};

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

function hhmm(value: string | undefined): string | null {
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(value ?? "");
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

/** An end time counts only with a start before it (both "HH:MM", so they compare as text). */
function endAfter(start: string | null, end: string | null): string | null {
  return start && end && end > start ? end : null;
}

function isStatus(value: unknown): value is ApptStatus {
  return typeof value === "string" && (APPT_STATUSES as readonly string[]).includes(value);
}

/** Claude's structured output -> an editable draft (fields used as returned, then validated). */
function aiApptToDraft(
  a: AiAppt,
  mapping: Record<string, string>,
  catalog: Catalog,
  settings: EngineSettings,
  rawText: string,
  /**
   * Reading a new message: a date counts only when Claude says the message stated it. A guessed
   * "today" is dropped, so the app can use the day on screen and mark it for checking.
   */
  onlyStatedDates = false,
): ApptDraft {
  const doctor = a.doctor && settings.doctors.includes(a.doctor) ? a.doctor : null;
  const room = parseRoom(a.room ?? ""); // formatting only: "vip3" -> "VIP 3"
  const refs: string[] = [];
  const addRefs = (found: string[]) => {
    for (const x of found) if (x && !refs.includes(x)) refs.push(x);
  };
  for (const r of a.doc_refs ?? []) {
    const found = findDocRefs(r, settings.homeDocPrefixes);
    addRefs(found.length ? found : [cleanSpaces(r).toUpperCase()]);
  }
  // A number written in the Package line is a document number even when Claude only copied it into
  // `package`: the recon depends on it, so it is never left to chance.
  addRefs(findDocRefs(a.package, settings.homeDocPrefixes));
  const items: ApptDraftItem[] = (a.treatments ?? []).map((t) => {
    const raw = cleanSpaces(t.as_written);
    // An unknown code is kept as text and flagged for review; there is no rule-based guessing.
    const code = t.code && t.code !== "UNKNOWN" && catalog.get(t.code) ? t.code : null;
    return {
      code,
      raw: raw || code || "",
      sessionNo: t.session_no || null,
      sessionTotal: t.session_total || null,
    };
  });
  const nric = a.nric_placeholder ? (mapping[a.nric_placeholder] ?? "") : "";
  const status = room.status ?? (isStatus(a.status) ? a.status : "scheduled");

  const draft = emptyDraft({
    key: draftKey(),
    date: a.date && ISO_RE.test(a.date) && !(onlyStatedDates && a.date_stated === false) ? a.date : null,
    timeText: cleanSpaces(a.time),
    timeStart: hhmm(a.time_24h),
    // Only an end the message gave, and only when it is after the start.
    timeEnd: endAfter(hhmm(a.time_24h), hhmm(a.time_end_24h)),
    customerName: cleanSpaces(a.customer_name),
    altNames: (a.other_names ?? []).map((n) => cleanSpaces(n)).filter(Boolean),
    memberCode: cleanSpaces(a.member_code).toUpperCase(),
    nricMasked: maskId(nric),
    doctor,
    listDoctor: doctor,
    room: room.room,
    roomStaff: room.staff,
    agent: cleanSpaces(a.agent),
    tags: [...new Set((a.tags ?? []).filter((t) => ["MJO", "STAFF", "FOC"].includes(t)))].sort(),
    docRefs: refs,
    packageText: cleanSpaces(a.package),
    remarks: cleanSpaces(a.remarks),
    status,
    items,
    reviewNotes: a.uncertain ? [`AI note: ${a.uncertain}`] : [],
    rawText: rawText.trim(),
  });
  if (nric) draft.nric = nric;
  return finalizeDraft(draft);
}

function effort(kind: "parse"): Effort {
  const value = kind === "parse" ? serverEnv().claudeEffortParse : "medium";
  return (["low", "medium", "high", "xhigh", "max"] as const).includes(value as Effort) ? (value as Effort) : "medium";
}

function header(today: IsoDate) {
  return `Message date: ${today} (${formatWeekdayLong(today)}), timezone Asia/Kuala_Lumpur.`;
}

/** Read one typed message. Throws AIError if Claude is not configured, unreachable or declines. */
export async function parseMessage(
  text: string,
  ctx: { catalog: Catalog; settings: EngineSettings; today: IsoDate; role: string },
): Promise<ParsedMessage> {
  const { text: redacted, mapping } = redactIds(text);
  const codes = [...ctx.catalog.treatments.keys()].sort();
  const data = await jsonCall<AiParse>({
    kind: "parse",
    system: parseSystem(ctx.catalog.describeForPrompt(), ctx.settings.doctors),
    user: `${header(ctx.today)}\nSender role: ${ctx.role}.\nMessage:\n<<<\n${redacted}\n>>>`,
    schema: parseSchema(codes, ctx.settings.doctors),
    effort: effort("parse"),
    model: aiModel("parse"),
  });

  const drafts = (data.appointments ?? []).map((a) => aiApptToDraft(a, mapping, ctx.catalog, ctx.settings, text, true));
  const intentRaw = data.intent ?? "other";
  let intent: ParsedMessage["intent"] =
    intentRaw === "create_appointments" ||
    intentRaw === "update_status" ||
    intentRaw === "edit_appointment" ||
    intentRaw === "question"
      ? intentRaw
      : "other";
  if (intent === "create_appointments" && drafts.length === 0) intent = "other";

  const edits = (data.edits ?? [])
    .map((e) => ({
      appointmentId: e.appointment_id ? e.appointment_id : null,
      customerName: e.customer_name ? cleanSpaces(e.customer_name) : null,
      date: e.date && ISO_RE.test(e.date) ? e.date : null,
      change: cleanSpaces(e.change),
    }))
    .filter((e) => e.change && (e.appointmentId || e.customerName));
  if (intent === "edit_appointment" && edits.length === 0) intent = "other";

  return {
    intent,
    drafts,
    edits,
    statusUpdates: (data.status_updates ?? [])
      .filter((u) => isStatus(u.status))
      .map((u) => ({
        appointmentId: u.appointment_id ? u.appointment_id : null,
        customerName: u.customer_name ? cleanSpaces(u.customer_name) : null,
        date: u.date && ISO_RE.test(u.date) ? u.date : null,
        status: u.status as ApptStatus,
      })),
    question: data.question ? data.question : null,
    reply: data.reply ? data.reply : null,
  };
}

/**
 * Claude applies a plain-language correction ("2: time 3pm", "add NAD", "all in VIP 2") to draft
 * appointments. Throws AIError on failure; the caller's drafts are then left unchanged.
 */
export async function applyCorrection(
  drafts: ApptDraft[],
  correction: string,
  ctx: { catalog: Catalog; settings: EngineSettings; today: IsoDate },
): Promise<ApptDraft[]> {
  const draftJson = JSON.stringify(
    drafts.map((d, i) => ({
      number: i + 1,
      date: d.date,
      time: d.timeText,
      time_24h: d.timeStart,
      time_end_24h: d.timeEnd ?? "",
      customer_name: d.customerName,
      other_names: d.altNames,
      member_code: d.memberCode || null,
      doctor: d.doctor,
      room: d.room,
      treatments: d.items.map((it) => ({
        code: it.code ?? "UNKNOWN",
        as_written: it.raw,
        session_no: it.sessionNo,
        session_total: it.sessionTotal,
      })),
      doc_refs: d.docRefs,
      package: d.packageText,
      remarks: d.remarks,
      agent: d.agent,
      tags: d.tags,
      status: d.status,
      nric: d.nric ?? "",
    })),
  );
  const a = redactIds(correction);
  const b = redactIds(draftJson);
  const mapping = { ...b.mapping };
  // Placeholders are numbered per text, so the correction's [ID1] may be a different number than
  // the draft's [ID1]. Renumber the correction's placeholders into the draft's numbering.
  const rename = new Map<string, string>();
  for (const [placeholder, value] of Object.entries(a.mapping)) {
    const existing = Object.entries(mapping).find(([, v]) => v === value)?.[0];
    const key = existing ?? `[ID${Object.keys(mapping).length + 1}]`;
    mapping[key] = value;
    rename.set(placeholder, key);
  }
  const correctionText = a.text.replace(/\[ID\d+\]/g, (p) => rename.get(p) ?? p);

  const codes = [...ctx.catalog.treatments.keys()].sort();
  const data = await jsonCall<AiParse>({
    kind: "correct",
    system: parseSystem(ctx.catalog.describeForPrompt(), ctx.settings.doctors),
    user:
      `${header(ctx.today).replace(", timezone Asia/Kuala_Lumpur", "")}\n${CORRECTION_INSTRUCTIONS}\n\n` +
      `Draft appointments (JSON):\n${b.text}\n\nCorrection from the user:\n<<<\n${correctionText}\n>>>`,
    schema: parseSchema(codes, ctx.settings.doctors),
    effort: effort("parse"),
    model: aiModel("parse"),
  });

  const next = data.appointments ?? [];
  if (next.length === 0) {
    throw new AIError("Claude couldn't apply that change. Try wording it differently, e.g. “time 3pm” or “add NAD”.");
  }
  // Which draft each corrected appointment came from. A correction can remove, add or reorder
  // drafts, so position alone is not identity: match on the customer first, and fall back to the
  // position only when the list kept its length (the n-th is then still the n-th, e.g. a renamed
  // customer). An appointment with no match is new and inherits nothing, least of all an NRIC.
  const used = new Set<number>();
  const sameLength = next.length === drafts.length;
  return next.map((a2, idx) => {
    const key = nameKey(a2.customer_name ?? "");
    let from = key ? drafts.findIndex((d, i) => !used.has(i) && nameKey(d.customerName) === key) : -1;
    if (from < 0 && sameLength && !used.has(idx)) from = idx;
    const base = from >= 0 ? drafts[from] : undefined;
    if (from >= 0) used.add(from);
    const draft = aiApptToDraft(a2, mapping, ctx.catalog, ctx.settings, base?.rawText ?? drafts[0]?.rawText ?? correction);
    if (base) {
      draft.key = base.key;
      if (base.id) draft.id = base.id;
      // The NRIC is never edited through Claude: keep what the draft already had.
      if (!draft.nric && base.nric) draft.nric = base.nric;
      if (!draft.nricMasked) draft.nricMasked = base.nricMasked;
      // A schedule column that differs from the attending doctor survives unrelated corrections.
      if (base.listDoctor && base.listDoctor !== base.doctor && draft.doctor === base.doctor) {
        draft.listDoctor = base.listDoctor;
      }
      // Claude does not see the end time or who the booking comes with: they survive a correction
      // that leaves the start time alone.
      if (!draft.timeEnd && base.timeEnd && draft.timeStart === base.timeStart) draft.timeEnd = base.timeEnd;
      draft.groupId = base.groupId;
      draft.groupWith = base.groupWith;
    }
    return draft;
  });
}

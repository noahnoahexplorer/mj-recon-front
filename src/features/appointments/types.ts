import type { IsoDate } from "@/lib/dates";

export const APPT_STATUSES = ["scheduled", "done", "no_show", "cancelled", "postponed"] as const;
export type ApptStatus = (typeof APPT_STATUSES)[number];

/** Statuses that mean the treatment did not happen, so no DO is expected. */
export const NOT_PERFORMED: readonly ApptStatus[] = ["no_show", "cancelled", "postponed"];

export type WriteVia = "human" | "ai" | "import";

export type ApptItem = {
  id: number;
  /** Catalog code, or null when the treatment text was not recognised. */
  code: string | null;
  /** The treatment as written by staff. */
  raw: string;
  sessionNo: number | null;
  sessionTotal: number | null;
  fromRemarks: boolean;
  note: string;
};

/** An appointment as the UI sees it. The full NRIC is never part of this; only the masked form. */
export type Appointment = {
  id: number;
  date: IsoDate;
  timeText: string;
  timeStart: string | null;
  /** When the room is free again ("HH:MM"). Null = start + the usual length in the room rules. */
  timeEnd: string | null;
  customerName: string;
  altNames: string[];
  nricMasked: string;
  memberCode: string;
  /** Who attends (may come from the remarks). */
  doctor: string | null;
  /** The schedule column the booking sits under. */
  listDoctor: string | null;
  /** The room as written. When it is a room from the list, `roomId` is set and this is its name. */
  room: string;
  /** The room from the list. Null = no room yet, or room text that is not in the list. */
  roomId: number | null;
  /** Bookings with the same value came together and may share a room. */
  groupId: string | null;
  roomStaff: string;
  agent: string;
  tags: string[];
  docRefs: string[];
  packageText: string;
  treatmentText: string;
  remarks: string;
  status: ApptStatus;
  statusSource: string;
  needsReview: boolean;
  reviewNotes: string[];
  source: "app" | "xlsx";
  sheetRef: string;
  rawText: string;
  createdVia: WriteVia;
  createdBy: string | null;
  createdAt: string;
  updatedVia: WriteVia;
  updatedBy: string | null;
  updatedAt: string;
  items: ApptItem[];
};

/**
 * The editable shape of an appointment: what the form, the AI drafts and the save functions
 * exchange. `nric` is only present when the staff member typed one in this session.
 */
export type ApptDraft = {
  /** Client-side key for lists; not stored. */
  key: string;
  /** Set when editing an existing appointment. */
  id?: number;
  date: IsoDate | null;
  timeText: string;
  timeStart: string | null;
  timeEnd: string | null;
  customerName: string;
  altNames: string[];
  nric?: string;
  nricMasked: string;
  memberCode: string;
  doctor: string | null;
  listDoctor: string | null;
  /** A room name from the list (or text as typed; the database links it to the list). */
  room: string;
  /** The saved booking's group, for the room picker. Read only: never sent back. */
  groupId?: string | null;
  /** The id of a booking this one comes with: saving puts the two in one group. */
  groupWith?: number | null;
  roomStaff: string;
  agent: string;
  tags: string[];
  docRefs: string[];
  packageText: string;
  remarks: string;
  status: ApptStatus;
  items: ApptDraftItem[];
  /** Things a person should check before saving (unrecognised treatment, no name ...). */
  reviewNotes: string[];
  needsReview: boolean;
  rawText: string;
  /** The message gave no date, so the day being viewed was filled in. UI hint only. */
  dateAssumed?: boolean;
};

export type ApptDraftItem = {
  code: string | null;
  raw: string;
  sessionNo: number | null;
  sessionTotal: number | null;
  fromRemarks?: boolean;
  note?: string;
};

export const TAGS = ["MJO", "STAFF", "FOC"] as const;

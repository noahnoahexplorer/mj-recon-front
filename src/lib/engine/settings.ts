/**
 * Engine settings: every business assumption the reconciliation depends on, in one place.
 * Defaults mirror the Telegram bot's `config.py`. Several of them are inferred from the October 2026 data and
 * are NOT confirmed by the business yet (see the comments).
 */
import { addDays, weekday, type IsoDate } from "./dates";

export const STATUSES = {
  scheduled: "Scheduled",
  done: "Done",
  no_show: "No-show",
  cancelled: "Cancelled",
  postponed: "Postponed",
} as const;

export type ApptStatus = keyof typeof STATUSES;

export const APPT_STATUSES = Object.keys(STATUSES) as ApptStatus[];

/** Appointment statuses that mean the treatment did NOT happen, so no DO is expected. */
export const NOT_PERFORMED_STATUSES: ReadonlySet<string> = new Set(["no_show", "cancelled", "postponed"]);

export function isApptStatus(value: unknown): value is ApptStatus {
  return typeof value === "string" && (APPT_STATUSES as string[]).includes(value);
}

/** True when the appointment status means the treatment took place (or is expected to). */
export function performed(status: string): boolean {
  return !NOT_PERFORMED_STATUSES.has(status);
}

/** The label used for the nurse list (sheet column "Nurse", "SN Siti" in remarks). */
export const NURSE = "Nurse";

export interface EngineSettings {
  /**
   * Doctor lists, in display order. Names starting with "Dr " are recognised by their last word
   * ("Dr Tong" -> "tong"); `NURSE` is recognised by nurse / SN / staff nurse / Siti.
   */
  doctors: string[];
  /** Doc-number prefixes that belong to the outlet whose DO listing is uploaded. */
  homeDocPrefixes: string[];
  /** Appointment tags whose DOs are issued in another system (not in this DO listing). UNCONFIRMED for MJO. */
  outOfScopeTags: string[];
  /** Words in package / remarks / agent meaning the package was sold by another entity or outlet. */
  otherOutletKeywords: string[];
  /** Product code prefixes treated as treatment / service items (others are retail). */
  treatmentProductPrefixes: string[];
  /** The DO or bill may be keyed up to N days after the treatment. */
  matchLateDays: number;
  /** A single-session bill may be keyed up to N days before the treatment. */
  matchEarlyDaysSingle: number;
  /** A package may be bought up to N days before the session that uses it. */
  matchEarlyDaysPackage: number;
  /** Name score (0-100) for an exact customer match. */
  nameStrict: number;
  /** Name score (0-100) for "same customer, spelt differently". */
  nameFuzzy: number;
  /** Same customer + treatment within N days already matched = possible duplicate / rescheduled entry. */
  duplicateWindowDays: number;
  /**
   * Off (0) by default: the recon is run after CS's cut-off, so a missing DO is flagged straight away.
   * N > 0 shows a treatment as "awaiting DO" until the DO listing runs N working days past it.
   */
  doGraceDays: number;
  /** Working days as Python `weekday()` numbers (Mon = 0 ... Sun = 6). Default Tue-Sat (inferred, UNCONFIRMED). */
  businessWeekdays: number[];
  publicHolidays: IsoDate[];
}

export const DEFAULT_SETTINGS: EngineSettings = {
  doctors: ["Dr Ryan", "Dr Tong", "Dr Chang", "Dr Goh", NURSE],
  homeDocPrefixes: ["HSCMW-KPMG"],
  outOfScopeTags: ["MJO"],
  otherOutletKeywords: ["tresure", "treasure"],
  treatmentProductPrefixes: ["HP", "IB", "HSS", "TT", "TP"],
  matchLateDays: 7,
  matchEarlyDaysSingle: 14,
  matchEarlyDaysPackage: 365,
  nameStrict: 90,
  nameFuzzy: 75,
  duplicateWindowDays: 3,
  doGraceDays: 0,
  businessWeekdays: [1, 2, 3, 4, 5],
  publicHolidays: [],
};

/** Defaults with overrides. Lists are normalised the way the bot's `load_settings` does (prefixes/tags upper, keywords lower). */
export function makeSettings(overrides: Partial<EngineSettings> = {}): EngineSettings {
  const s = { ...DEFAULT_SETTINGS, ...overrides };
  return {
    ...s,
    doctors: [...s.doctors],
    homeDocPrefixes: s.homeDocPrefixes.map((p) => p.toUpperCase()),
    outOfScopeTags: s.outOfScopeTags.map((p) => p.toUpperCase()),
    otherOutletKeywords: s.otherOutletKeywords.map((p) => p.toLowerCase()),
    treatmentProductPrefixes: s.treatmentProductPrefixes.map((p) => p.toUpperCase()),
    businessWeekdays: [...s.businessWeekdays],
    publicHolidays: [...s.publicHolidays],
    doGraceDays: Math.max(0, s.doGraceDays),
  };
}

export function isBusinessDay(settings: EngineSettings, d: IsoDate): boolean {
  return settings.businessWeekdays.includes(weekday(d)) && !settings.publicHolidays.includes(d);
}

/** Working days `d` with `start < d <= end`. */
export function businessDaysAfter(settings: EngineSettings, start: IsoDate, end: IsoDate): number {
  let n = 0;
  let d = addDays(start, 1);
  while (d <= end) {
    if (isBusinessDay(settings, d)) n += 1;
    d = addDays(d, 1);
  }
  return n;
}

/** Date by which the DO should be keyed (the Nth working day after the treatment; the same day when N = 0). */
export function doDueDate(settings: EngineSettings, apptDate: IsoDate): IsoDate {
  let d = apptDate;
  let n = 0;
  while (n < settings.doGraceDays) {
    d = addDays(d, 1);
    if (isBusinessDay(settings, d)) n += 1;
  }
  return d;
}

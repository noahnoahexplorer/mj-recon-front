/**
 * Calendar-day helpers for the UI. A day is an ISO string "YYYY-MM-DD" in the clinic's time zone;
 * all arithmetic is done in UTC on that string so the server's or browser's zone never shifts it.
 */

import { APP_TIMEZONE } from "@/lib/env";

export type IsoDate = string;

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== "string" || !ISO_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function toUtc(iso: IsoDate) {
  return new Date(`${iso}T00:00:00Z`);
}

function fromUtc(d: Date): IsoDate {
  return d.toISOString().slice(0, 10);
}

/** Today's date in the clinic time zone. */
export function todayIso(now: Date = new Date()): IsoDate {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** The hour of the day (0-23) in the clinic time zone. */
export function clinicHour(now: Date = new Date()): number {
  const hour = new Intl.DateTimeFormat("en-GB", { timeZone: APP_TIMEZONE, hour: "2-digit", hourCycle: "h23" }).format(now);
  return Number(hour) % 24;
}

export function addDays(iso: IsoDate, days: number): IsoDate {
  const d = toUtc(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return fromUtc(d);
}

export function diffDays(a: IsoDate, b: IsoDate): number {
  return Math.round((toUtc(a).getTime() - toUtc(b).getTime()) / 86_400_000);
}

/** 0 = Sunday ... 6 = Saturday. */
export function weekday(iso: IsoDate): number {
  return toUtc(iso).getUTCDay();
}

/** Monday of the week containing `iso`. */
export function startOfWeek(iso: IsoDate): IsoDate {
  const wd = weekday(iso);
  return addDays(iso, wd === 0 ? -6 : 1 - wd);
}

export function startOfMonth(iso: IsoDate): IsoDate {
  return `${iso.slice(0, 7)}-01`;
}

export function endOfMonth(iso: IsoDate): IsoDate {
  const d = toUtc(startOfMonth(iso));
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return fromUtc(d);
}

export function addMonths(iso: IsoDate, months: number): IsoDate {
  const d = toUtc(startOfMonth(iso));
  d.setUTCMonth(d.getUTCMonth() + months);
  return fromUtc(d);
}

export function eachDay(start: IsoDate, end: IsoDate): IsoDate[] {
  const out: IsoDate[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...opts });
const F_FULL = fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
const F_MEDIUM = fmt({ weekday: "short", day: "numeric", month: "short", year: "numeric" });
const F_SHORT = fmt({ day: "numeric", month: "short" });
const F_SHORT_YEAR = fmt({ day: "numeric", month: "short", year: "numeric" });
const F_WEEKDAY = fmt({ weekday: "short" });
const F_WEEKDAY_LONG = fmt({ weekday: "long" });
const F_MONTH = fmt({ month: "long", year: "numeric" });

/** "Saturday, 5 December 2026" */
export const formatDayFull = (iso: IsoDate) => F_FULL.format(toUtc(iso));
/** "Sat, 5 Dec 2026" */
export const formatDay = (iso: IsoDate) => F_MEDIUM.format(toUtc(iso));
/** "5 Dec" */
export const formatDayShort = (iso: IsoDate) => F_SHORT.format(toUtc(iso));
/** "5 Dec 2026" */
export const formatDayYear = (iso: IsoDate) => F_SHORT_YEAR.format(toUtc(iso));
/** "Sat" */
export const formatWeekday = (iso: IsoDate) => F_WEEKDAY.format(toUtc(iso));
/** "Saturday" */
export const formatWeekdayLong = (iso: IsoDate) => F_WEEKDAY_LONG.format(toUtc(iso));
/** "December 2026" */
export const formatMonth = (iso: IsoDate) => F_MONTH.format(toUtc(iso));

/** "1 – 31 Oct 2026", "28 Sep – 4 Oct 2026", "5 Dec 2026" */
export function formatRange(start: IsoDate, end: IsoDate): string {
  if (start === end) return formatDayYear(start);
  if (start.slice(0, 7) === end.slice(0, 7)) {
    return `${Number(start.slice(8))} – ${formatDayYear(end)}`;
  }
  if (start.slice(0, 4) === end.slice(0, 4)) {
    return `${formatDayShort(start)} – ${formatDayYear(end)}`;
  }
  return `${formatDayYear(start)} – ${formatDayYear(end)}`;
}

/** "Today", "Tomorrow", "Yesterday" or null. */
export function relativeDayLabel(iso: IsoDate, today: IsoDate): string | null {
  const d = diffDays(iso, today);
  if (d === 0) return "Today";
  if (d === 1) return "Tomorrow";
  if (d === -1) return "Yesterday";
  return null;
}

/** "14:30" -> "2:30 pm". Returns "" for a missing time. */
export function formatTime(hhmm: string | null | undefined): string {
  if (!hhmm) return "";
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm);
  if (!m) return hhmm;
  const h = Number(m[1]);
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m[2]} ${suffix}`;
}

const F_STAMP = new Intl.DateTimeFormat("en-GB", {
  timeZone: APP_TIMEZONE,
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

/** A timestamp (ISO instant) as clinic-local "5 Dec, 2:30 pm". */
export function formatStamp(ts: string | Date): string {
  return F_STAMP.format(typeof ts === "string" ? new Date(ts) : ts);
}

/** "just now", "5 min ago", "3 h ago", otherwise the clinic-local stamp. */
export function formatAgo(ts: string | Date, now: Date = new Date()): string {
  const then = typeof ts === "string" ? new Date(ts) : ts;
  const sec = Math.round((now.getTime() - then.getTime()) / 1000);
  if (sec < 45) return "just now";
  if (sec < 3600) return `${Math.round(sec / 60)} min ago`;
  if (sec < 86_400) return `${Math.round(sec / 3600)} h ago`;
  return formatStamp(then);
}

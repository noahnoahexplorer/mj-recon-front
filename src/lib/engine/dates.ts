/**
 * Calendar dates as ISO strings (`YYYY-MM-DD`). No JavaScript `Date` objects cross the engine's API, so there is
 * no time-zone arithmetic anywhere: a clinic day is a clinic day. ISO strings also sort correctly as text.
 */

/** A calendar date, `YYYY-MM-DD`. */
export type IsoDate = string;

const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAME = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
/** Indexed like Python's `date.weekday()`: Monday = 0 ... Sunday = 6. */
const WEEKDAY_ABBR = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function monthAbbr(month: number): string {
  return MONTH_ABBR[month - 1];
}

export function monthName(month: number): string {
  return MONTH_NAME[month - 1];
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

export function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** Number of days in a month (1-12), like `calendar.monthrange(y, m)[1]`. */
export function daysInMonth(y: number, m: number): number {
  if (m === 2) return isLeapYear(y) ? 29 : 28;
  return [4, 6, 9, 11].includes(m) ? 30 : 31;
}

/** Build a date, or `null` when it is not a real calendar date (same range as Python: years 1-9999). */
export function safeDate(y: number, m: number, d: number): IsoDate | null {
  if (![y, m, d].every(Number.isInteger)) return null;
  if (y < 1 || y > 9999 || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
}

export function dateParts(d: IsoDate): { y: number; m: number; d: number } {
  return { y: Number(d.slice(0, 4)), m: Number(d.slice(5, 7)), d: Number(d.slice(8, 10)) };
}

/** True for a well-formed, real `YYYY-MM-DD` date. */
export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const { y, m, d } = dateParts(value);
  return safeDate(y, m, d) === value;
}

/** Days since 1970-01-01 (proleptic Gregorian). */
export function toEpochDay(date: IsoDate): number {
  const { y: year, m, d } = dateParts(date);
  const y = m <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function fromEpochDay(n: number): IsoDate {
  const z = n + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
}

export function addDays(date: IsoDate, n: number): IsoDate {
  return fromEpochDay(toEpochDay(date) + n);
}

/** `a - b` in days. */
export function diffDays(a: IsoDate, b: IsoDate): number {
  return toEpochDay(a) - toEpochDay(b);
}

/** Python's `date.weekday()`: Monday = 0 ... Sunday = 6. */
export function weekday(date: IsoDate): number {
  return (((toEpochDay(date) + 3) % 7) + 7) % 7;
}

export function firstOfMonth(date: IsoDate): IsoDate {
  return date.slice(0, 8) + "01";
}

export function lastOfMonth(date: IsoDate): IsoDate {
  const { y, m } = dateParts(date);
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(daysInMonth(y, m), 2)}`;
}

/** `strftime` for the handful of English formats the engine prints. */
export type DateFormat = "%d %b" | "%a %d %b" | "%a %d %b %Y" | "%d %b %Y" | "%d-%m" | "%d-%m-%Y";

export function strftime(date: IsoDate, format: DateFormat): string {
  const { y, m, d } = dateParts(date);
  const dd = pad(d, 2);
  const mon = MONTH_ABBR[m - 1];
  const wd = WEEKDAY_ABBR[weekday(date)];
  switch (format) {
    case "%d %b":
      return `${dd} ${mon}`;
    case "%a %d %b":
      return `${wd} ${dd} ${mon}`;
    case "%a %d %b %Y":
      return `${wd} ${dd} ${mon} ${pad(y, 4)}`;
    case "%d %b %Y":
      return `${dd} ${mon} ${pad(y, 4)}`;
    case "%d-%m":
      return `${dd}-${pad(m, 2)}`;
    case "%d-%m-%Y":
      return `${dd}-${pad(m, 2)}-${pad(y, 4)}`;
  }
}

/** Today's calendar date in a time zone (default: the clinic's). */
export function todayIn(timeZone = "Asia/Kuala_Lumpur", now: Date = new Date()): IsoDate {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

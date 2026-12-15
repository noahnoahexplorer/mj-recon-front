/** Text helpers: customer names, times, dates/periods, document refs, NRIC masking. */
import {
  addDays,
  dateParts,
  daysInMonth,
  diffDays,
  firstOfMonth,
  lastOfMonth,
  monthAbbr,
  monthName,
  safeDate,
  strftime,
  weekday,
  type IsoDate,
} from "./dates";
import { tokenSetRatio, tokenSortRatio } from "./fuzz";
import { pyInt, pyRound, pySplit, pyStrip, re, reEscape } from "./pyre";

// ----------------------------------------------------------------------------- names

const HONORIFICS = [
  "dato seri", "dato' seri", "datuk seri", "dato sri", "dato' sri", "datuk sri",
  "datin seri", "datin sri", "tan sri", "puan sri", "toh puan",
  "datuk", "dato'", "dato", "datin", "tun", "dr.", "dr", "prof.", "prof",
  "mr.", "mr", "mrs.", "mrs", "ms.", "ms", "miss", "mdm.", "mdm", "madam",
  "encik", "en.", "puan", "cik", "haji", "hj.", "hj", "hajah", "sir",
];
const HONORIFIC_RE = re(
  "^(?:(?:" +
    [...HONORIFICS]
      .sort((a, b) => b.length - a.length)
      .map(reEscape)
      .join("|") +
    ")\\s+)+",
  "i",
);
const BRACKET_RE = re(String.raw`\((?:[^()]|\([^()]*\))*\)`);
const NAME_STOP_TOKENS = new Set(["BIN", "BINTI", "BTE", "BT", "A/L", "A/P", "AL", "AP"]);
const WS_RE = re(String.raw`\s+`);

export function cleanSpaces(s: string | null | undefined): string {
  return pyStrip(WS_RE.sub(" ", (s ?? "").replaceAll(" ", " ")));
}

export function stripBrackets(s: string): string {
  let prev: string | null = null;
  while (prev !== s) {
    prev = s;
    s = BRACKET_RE.sub(" ", s);
  }
  return cleanSpaces(s);
}

/** Normalised key for matching customer names across sources. */
export function nameKey(name: string | null | undefined): string {
  if (!name) return "";
  let s = stripBrackets(String(name));
  s = s.split("@")[0];
  s = cleanSpaces(s);
  s = HONORIFIC_RE.sub("", s);
  s = s.toUpperCase().replaceAll("A/P", " ").replaceAll("A/L", " ");
  s = re("[^A-Z0-9 ]+").sub(" ", s);
  return pySplit(s)
    .filter((t) => !NAME_STOP_TOKENS.has(t))
    .join(" ");
}

/** All matching keys for a display name ("A @ B" gives both A and B) plus alternates. */
export function nameVariants(name: string | null | undefined, altNames?: readonly string[] | null): string[] {
  const keys: string[] = [];
  const raw = stripBrackets(String(name ?? ""));
  for (const part of raw.split("@")) {
    const k = nameKey(part);
    if (k && !keys.includes(k)) keys.push(k);
  }
  for (const alt of altNames ?? []) {
    const k = nameKey(alt);
    if (k && !keys.includes(k)) keys.push(k);
  }
  return keys;
}

/** 0-100 similarity between two customers' name keys (order-insensitive). */
export function nameScore(keysA: readonly string[], keysB: readonly string[]): number {
  let best = 0;
  for (const a of keysA) {
    for (const b of keysB) {
      if (!a || !b) continue;
      if (a === b) return 100;
      const ta = pySplit(a);
      const tb = pySplit(b);
      const sortR = tokenSortRatio(a, b);
      let setR = tokenSetRatio(a, b);
      if (Math.min(ta.length, tb.length) === 1) {
        // "SUDARMONO" vs "SUDARMONO HALIM": plausible, never certain.
        setR = Math.min(setR, 88);
      }
      // Same tokens but one name is a strict subset: slightly below exact.
      if (setR === 100 && ta.length !== tb.length) setR = 96;
      best = Math.max(best, pyRound(Math.max(sortR, setR)));
    }
  }
  return best;
}

export function displayName(name: string | null | undefined): string {
  return name ? cleanSpaces(name).toUpperCase() : "";
}

// ----------------------------------------------------------------------------- NRIC

/** Malaysian NRIC, with or without dashes. Use `.search()` / `.finditer()`. */
export const NRIC_RE = re(String.raw`\b\d{6}-?\d{2}-?\d{4}\b`);

/** Mask an NRIC / passport number, keeping the last 4 characters. */
export function maskId(value: string | null | undefined): string {
  if (!value) return "";
  const v = Array.from(WS_RE.sub("", String(value)));
  if (v.length <= 4) return "*".repeat(v.length);
  return re("[A-Za-z0-9]").sub("*", v.slice(0, -4).join("")) + v.slice(-4).join("");
}

// ----------------------------------------------------------------------------- doc refs

export const DOC_REF_RE = re(
  String.raw`(?<![A-Za-z0-9])(` +
    String.raw`[A-Za-z]{2,}(?:\([A-Za-z]{2,}\))?(?:-[A-Za-z0-9]+){0,3}?-[A-Za-z]{0,4}\d{4,}` +
    String.raw`|IV/\d+/\d{3,}` +
    String.raw`)(?![A-Za-z0-9])`,
);
export const MEMBER_CODE_RE = re(String.raw`(?<![A-Za-z0-9])(MY\d{8}|\d{13})(?![A-Za-z0-9])`, "i");

/**
 * Document numbers in free text (HSCMW-KPMG-DO01695, MJM-HQ-CB00195, IV/1/000989 ...), upper-cased, in order.
 * A treatment label glued to a home-outlet ref is dropped: "AO-HSCMW-KPMG-DO01706" -> "HSCMW-KPMG-DO01706".
 */
export function findDocRefs(text: string | null | undefined, homePrefixes: readonly string[] = []): string[] {
  const refs: string[] = [];
  for (const m of DOC_REF_RE.finditer(text ?? "")) {
    let ref = m[1].toUpperCase();
    for (const hp of homePrefixes) {
      const pos = ref.indexOf(hp.toUpperCase());
      if (pos > 0) {
        ref = ref.slice(pos);
        break;
      }
    }
    if (!refs.includes(ref)) refs.push(ref);
  }
  return refs;
}

export function stripDocRefs(text: string | null | undefined): string {
  let s = DOC_REF_RE.sub(" ", text ?? "");
  s = MEMBER_CODE_RE.sub(" ", s);
  return cleanSpaces(s);
}

export function findMemberCodes(text: string | null | undefined): string[] {
  const out: string[] = [];
  for (const m of MEMBER_CODE_RE.finditer(text ?? "")) {
    const code = m[1].toUpperCase();
    if (!out.includes(code)) out.push(code);
  }
  return out;
}

export function isHomeRef(ref: string, homePrefixes: readonly string[]): boolean {
  const r = ref.toUpperCase();
  return homePrefixes.some((p) => r.startsWith(p.toUpperCase()));
}

// ----------------------------------------------------------------------------- time

const TIME_TOKEN_RE = re(
  String.raw`(?<![\d/])(\d{1,2})(?:\s*[:.]\s*(\d{2})|\s(\d{2})(?=\s*(?:am|pm)))?\s*(am|pm|a\.m\.|p\.m\.)?`,
  "i",
);
const COMPACT_TIME_RE = re(String.raw`(?<!\d)(\d{3,4})\s*(am|pm)`, "i");

function to24h(hour: number, minute: number, ampm: string | null | undefined): [number, number] | null {
  if (minute > 59 || hour > 23) return null;
  if (ampm) {
    const ap = ampm.toLowerCase().replaceAll(".", "");
    if (hour > 12 || hour === 0) return null;
    if (ap === "pm" && hour !== 12) hour += 12;
    if (ap === "am" && hour === 12) hour = 0;
  } else if (hour <= 7) {
    hour += 12; // clinic hours: "2.30" means 2:30pm
  }
  return [hour, minute];
}

function hhmm(conv: [number, number]): string {
  return `${String(conv[0]).padStart(2, "0")}:${String(conv[1]).padStart(2, "0")}`;
}

/** Best-effort start time 'HH:MM' from messy input ('1-2pm', '330pm', '9.30am', '2 to 3pm'). */
export function parseTime(text: string | null | undefined): string | null {
  if (!text) return null;
  const s = cleanSpaces(String(text)).toLowerCase();
  if (!s || !re(String.raw`\d`).test(s)) return null;
  const cm = COMPACT_TIME_RE.search(s);
  if (cm && !re(String.raw`\d\s*[:.]\s*\d`).test(s.slice(0, cm.index + cm[1].length))) {
    const digits = Array.from(cm[1]);
    const conv = to24h(pyInt(digits.slice(0, -2).join("")), pyInt(digits.slice(-2).join("")), cm[2]);
    if (conv) return hhmm(conv);
  }
  const tokens = TIME_TOKEN_RE.finditer(s);
  if (tokens.length === 0) return null;
  const first = tokens[0];
  const hour = pyInt(first[1]);
  const minute = pyInt(first[2] || first[3] || "0");
  let ampm: string | undefined = first[4];
  if (!ampm && tokens.length > 1) {
    // Range like "1-2pm" / "2 to 3pm" / "11 -11:30am": borrow the end's am/pm.
    const end = tokens[1];
    const endAmpm = end[4];
    if (endAmpm) {
      let candidate = endAmpm;
      const convStart = to24h(hour, minute, candidate);
      const convEnd = to24h(pyInt(end[1]), pyInt(end[2] || end[3] || "0"), endAmpm);
      if (convStart && convEnd && (convStart[0] > convEnd[0] || (convStart[0] === convEnd[0] && convStart[1] > convEnd[1]))) {
        candidate = "am";
      }
      ampm = candidate;
    }
  }
  const conv = to24h(hour, minute, ampm);
  return conv ? hhmm(conv) : null;
}

// ----------------------------------------------------------------------------- dates

const MONTHS = new Map<string, number>();
for (let i = 1; i <= 12; i += 1) MONTHS.set(monthAbbr(i).toLowerCase(), i);
for (let i = 1; i <= 12; i += 1) MONTHS.set(monthName(i).toLowerCase(), i);
MONTHS.set("sept", 9);
const WEEKDAYS: Record<string, number> = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 };

/** Pick the year closest to today for a day/month without a year. */
function yearFor(day: number, month: number, today: IsoDate): number {
  const ty = dateParts(today).y;
  let best: IsoDate | null = null;
  for (const y of [ty - 1, ty, ty + 1]) {
    const d = safeDate(y, month, day);
    if (d === null) continue;
    if (best === null || Math.abs(diffDays(d, today)) < Math.abs(diffDays(best, today))) best = d;
  }
  return best ? dateParts(best).y : ty;
}

/** Parse a single date: today/tmr/yesterday, weekday names, 27/10, 27/10/2026, 2026-10-27, 27 Oct. */
export function parseDateExpr(text: string | null | undefined, today: IsoDate): IsoDate | null {
  if (!text) return null;
  const s = cleanSpaces(String(text)).toLowerCase();
  if (re(String.raw`\b(today|tdy|tday)\b`).test(s)) return today;
  if (re(String.raw`\b(tomorrow|tmr|tmrw|tml|tomoro)\b`).test(s)) return addDays(today, 1);
  if (re(String.raw`\b(yesterday|ytd|ytdy)\b`).test(s)) return addDays(today, -1);
  let m = re(String.raw`\b(20\d{2})-(\d{1,2})-(\d{1,2})\b`).search(s);
  if (m) return safeDate(pyInt(m[1]), pyInt(m[2]), pyInt(m[3]));
  m = re(String.raw`\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\b`).search(s);
  if (m) {
    const d = pyInt(m[1]);
    const mo = pyInt(m[2]);
    const y = m[3];
    if (y) {
      const yi = pyInt(y) + (Array.from(y).length === 2 ? 2000 : 0);
      return safeDate(yi, mo, d);
    }
    if (mo >= 1 && mo <= 12) return safeDate(yearFor(d, mo, today), mo, d);
  }
  m = re(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?(?:\s+(20\d{2}))?\b`).search(s);
  if (m && MONTHS.has(m[2])) {
    const d = pyInt(m[1]);
    const mo = MONTHS.get(m[2]) as number;
    const y = m[3] ? pyInt(m[3]) : yearFor(d, mo, today);
    return safeDate(y, mo, d);
  }
  m = re(String.raw`\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?\b`).search(s);
  if (m && MONTHS.has(m[1])) {
    const d = pyInt(m[2]);
    const mo = MONTHS.get(m[1]) as number;
    const y = m[3] ? pyInt(m[3]) : yearFor(d, mo, today);
    return safeDate(y, mo, d);
  }
  m = re(String.raw`\b(next\s+)?(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b`).search(s);
  if (m) {
    const target = WEEKDAYS[m[2]];
    let delta = (((target - weekday(today)) % 7) + 7) % 7;
    if (m[1] && delta === 0) delta = 7;
    return addDays(today, delta);
  }
  return null;
}

function monthRange(y: number, mo: number): [IsoDate, IsoDate] | null {
  const a = safeDate(y, mo, 1);
  const b = safeDate(y, mo, daysInMonth(y, mo));
  return a && b ? [a, b] : null;
}

/** Parse a reporting period. Returns inclusive [start, end]. */
export function parsePeriod(text: string | null | undefined, today: IsoDate): [IsoDate, IsoDate] | null {
  const s = text ? cleanSpaces(text).toLowerCase() : "";
  if (!s) return null;
  const t = dateParts(today);
  if (["today", "tdy"].includes(s)) return [today, today];
  if (["yesterday", "ytd"].includes(s)) {
    const y = addDays(today, -1);
    return [y, y];
  }
  if (["week", "7d", "last7", "last 7 days"].includes(s)) return [addDays(today, -6), today];
  if (["lastweek", "last week"].includes(s)) {
    const start = addDays(today, -(weekday(today) + 7));
    return [start, addDays(start, 6)];
  }
  if (["thisweek", "this week"].includes(s)) return [addDays(today, -weekday(today)), today];
  if (["month", "thismonth", "this month", "mtd"].includes(s)) return [firstOfMonth(today), today];
  if (["lastmonth", "last month"].includes(s)) {
    const lastPrev = addDays(firstOfMonth(today), -1);
    return [firstOfMonth(lastPrev), lastPrev];
  }
  let m = re(String.raw`(\d+)\s*d(?:ays)?`).fullmatch(s);
  if (m) {
    const n = Math.max(1, pyInt(m[1]));
    return [addDays(today, -(n - 1)), today];
  }
  m = re(String.raw`(20\d{2})-(\d{1,2})`).fullmatch(s);
  if (m) {
    const mo = pyInt(m[2]);
    if (mo >= 1 && mo <= 12) return monthRange(pyInt(m[1]), mo);
  }
  m = re(String.raw`([a-z]{3,9})\.?(?:\s+(20\d{2}))?`).fullmatch(s);
  if (m && MONTHS.has(m[1])) {
    const mo = MONTHS.get(m[1]) as number;
    const y = m[2] ? pyInt(m[2]) : mo <= t.m ? t.y : t.y - 1;
    return monthRange(y, mo);
  }
  const parts = re(String.raw`\s*(?:\bto\b|–|—|\.\.|\s-\s|(?<=\d)-(?=\d{1,2}[/.]))\s*`).split(s);
  if (parts.length === 2) {
    const a = parseDateExpr(parts[0], today);
    const b = parseDateExpr(parts[1], today);
    if (a && b) return a <= b ? [a, b] : [b, a];
  }
  const single = parseDateExpr(s, today);
  return single ? [single, single] : null;
}

/**
 * Period for viewing appointments. Like parsePeriod, but "this week/month" run to the END of the week/month
 * (bookings are in the future), and "next week/month" are understood.
 */
export function parseApptPeriod(text: string | null | undefined, today: IsoDate): [IsoDate, IsoDate] | null {
  let s = text ? cleanSpaces(text).toLowerCase() : "";
  s = re(String.raw`^(for|in|on)\s+`).sub("", s);
  const t = dateParts(today);
  if (["week", "thisweek", "this week", "wk", "this wk"].includes(s)) {
    const start = addDays(today, -weekday(today));
    return [start, addDays(start, 6)];
  }
  if (["nextweek", "next week", "next wk"].includes(s)) {
    const start = addDays(today, -weekday(today) + 7);
    return [start, addDays(start, 6)];
  }
  if (["month", "thismonth", "this month", "mth", "this mth", "mtd"].includes(s)) {
    return [firstOfMonth(today), lastOfMonth(today)];
  }
  if (["nextmonth", "next month", "next mth"].includes(s)) {
    return t.m === 12 ? monthRange(t.y + 1, 1) : monthRange(t.y, t.m + 1);
  }
  const m = re(String.raw`([a-z]{3,9})\.?(?:\s+(20\d{2}))?`).fullmatch(s);
  if (m && MONTHS.has(m[1]) && !m[2]) {
    // A bare month name means the nearest one (Jan typed in Dec = next January).
    const mo = MONTHS.get(m[1]) as number;
    return monthRange(yearFor(15, mo, today), mo);
  }
  return parsePeriod(s, today);
}

/** "Tue 27 Oct 2026" (or "27 Oct 2026"). */
export function fmtDate(d: IsoDate | null | undefined, withWeekday = true): string {
  if (!d) return "";
  return strftime(d, withWeekday ? "%a %d %b %Y" : "%d %b %Y");
}

/** Parse a date written in an Excel cell as text: 'DD-MM-YYYY', 'DD/MM/YYYY', 'YYYY-MM-DD'. */
export function parseAnyDate(value: string | null | undefined): IsoDate | null {
  if (value === null || value === undefined) return null;
  const s = pyStrip(String(value));
  let m = re(String.raw`(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})`).fullmatch(s);
  if (m) return safeDate(pyInt(m[3]), pyInt(m[2]), pyInt(m[1]));
  m = re(String.raw`(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?`).fullmatch(s);
  if (m) return safeDate(pyInt(m[1]), pyInt(m[2]), pyInt(m[3]));
  return null;
}

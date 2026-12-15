/**
 * Parse MJ appointment entries from the appointment workbook (the Google Sheet exported as .xlsx):
 * one sheet per day, one column per doctor list (Dr Ryan / Dr Tong / Nurse ...), each cell a text block like
 *
 *     3.  LIM AH SENG
 *     NRIC/Passport no.: 900101-10-5678
 *     Time:1:30pm
 *     Treatment: Hepa +Aot 3/6
 *     Package: HSCMW-KPMG-DO01234
 *     Remarks:(cannulation by Dr Chang)
 *
 * with the room in the next column. This reader is deterministic. Messages typed by staff are read by Claude
 * instead (never by these rules); the web app still uses `ParsedAppt`, `parseRoom` and the review rules here.
 */
import type { Catalog, ItemMatch } from "./catalog";
import { monthAbbr, monthName, safeDate, todayIn, weekday, type IsoDate } from "./dates";
import { ratio } from "./fuzz";
import { isBlank, pyInt, pySplit, pyStrip, pyTitle, re, reEscape, uniq, type PyRe } from "./pyre";
import { NURSE, type ApptStatus, type EngineSettings } from "./settings";
import {
  cleanSpaces,
  findDocRefs,
  findMemberCodes,
  nameKey,
  NRIC_RE,
  parseDateExpr,
  parseTime,
  stripBrackets,
  stripDocRefs,
} from "./textnorm";
import { columnLetter, loadWorkbook, pyStr, type Cell, type SheetData, type WorkbookData } from "./xlsx";

const CORE_LABEL_RE = re(
  String.raw`^\s*(nric\s*/?\s*passport\s*no\.?|nric(?:\s*no\.?)?|passport(?:\s*no\.?)?|ic\s*no\.?` +
    String.raw`|time|treatments?|package|remarks?w?)\b\s*[:：]?\s*(.*)$`,
  "i",
);
const EXTRA_LABEL_RE = re(String.raw`^\s*(date|doctor|dr|room|agent|name|customer)\s*[:：]\s*(.*)$`, "i");
const SLOT_RE = re(String.raw`^\s*\d{1,2}\s*[.)]\s*`);
const BRACKET_GROUP_RE = re(String.raw`\((?:[^()]|\([^()]*\))*\)`);
const STATUS_PATTERNS: Array<[PyRe, ApptStatus]> = [
  [re(String.raw`\bpostpone[ds]?\b`, "i"), "postponed"],
  [re(String.raw`\bcancel(?:led|ed)?\b`, "i"), "cancelled"],
  [re(String.raw`\bno[\s-]?show\b`, "i"), "no_show"],
];
const WEEKDAY_IDX = new Map<string, number>([["mon", 0], ["tue", 1], ["wed", 2], ["thu", 3], ["fri", 4], ["sat", 5], ["sun", 6]]);

export interface ParsedAppt {
  apptDate: IsoDate | null;
  /** The time as written ("1-2pm"). */
  timeText: string;
  /** Start time `HH:MM`, or null when it could not be read. */
  timeStart: string | null;
  customerName: string;
  /** Other names for the same person ("A @ B", a full name in brackets). */
  altNames: string[];
  nric: string;
  memberCode: string;
  /** Who attends: the doctor/nurse named in the remarks, else the list (sheet column). */
  doctor: string | null;
  /** The doctor list (sheet column) the booking sits under. */
  listDoctor: string | null;
  room: string;
  roomStaff: string;
  agent: string;
  /** MJO / STAFF / FOC */
  tags: string[];
  /** Document numbers noted on the booking (CS writes the DO no. here after issuing it). */
  docRefs: string[];
  packageText: string;
  treatmentText: string;
  remarks: string;
  status: ApptStatus;
  items: ItemMatch[];
  needsReview: boolean;
  reviewNotes: string[];
  rawText: string;
  source: string;
  /** Stable identity of a sheet entry across re-imports (see `importSheets`). Empty for typed bookings. */
  sourceKey: string;
  /** Where the entry sits in the workbook, e.g. "2710 (Tue)!D4". */
  sheetRef: string;
}

export function newParsedAppt(init: Partial<ParsedAppt> = {}): ParsedAppt {
  return {
    apptDate: null,
    timeText: "",
    timeStart: null,
    customerName: "",
    altNames: [],
    nric: "",
    memberCode: "",
    doctor: null,
    listDoctor: null,
    room: "",
    roomStaff: "",
    agent: "",
    tags: [],
    docRefs: [],
    packageText: "",
    treatmentText: "",
    remarks: "",
    status: "scheduled",
    items: [],
    needsReview: false,
    reviewNotes: [],
    rawText: "",
    source: "",
    sourceKey: "",
    sheetRef: "",
    ...init,
  };
}

/** Flag an appointment for human review (each note once). */
export function addReview(p: ParsedAppt, note: string): void {
  p.needsReview = true;
  if (!p.reviewNotes.includes(note)) p.reviewNotes.push(note);
}

// ----------------------------------------------------------------------------- doctors / rooms

/** "Dr Tong" -> ["tong", "Dr Tong"] for every doctor whose name starts with "Dr ". */
function doctorShortNames(settings: EngineSettings): Map<string, string> {
  const out = new Map<string, string>();
  for (const d of settings.doctors) {
    if (!d.startsWith("Dr ")) continue;
    const words = pySplit(d);
    out.set(words[words.length - 1].toLowerCase(), d);
  }
  return out;
}

/** Map 'Dr Tong's (on medical leave)', 'DR.CHANG', 'doc goh', 'SN Sitti', 'Nurse' to the doctor list. */
export function canonicalDoctor(text: string | null | undefined, settings: EngineSettings): string | null {
  if (!text) return null;
  const t = text.toLowerCase();
  if (re(String.raw`\b(nurse|sn|staff\s+nurse|siti|sitti)\b`).test(t)) return NURSE;
  const prefixed = re(String.raw`\b(?:doctor|doc|dr)\.?\s*:?\s*([a-z]+)`)
    .finditer(t)
    .map((m) => m[1])
    .filter((c) => !["doctor", "doc", "dr"].includes(c));
  const candidates = prefixed.length > 0 ? prefixed : re("[a-z]+").finditer(t).map((m) => m[0]);
  const names = doctorShortNames(settings);
  for (const cand of candidates) {
    for (const [short, full] of names) {
      if (cand === short || (cand.length >= 4 && ratio(cand, short) >= 80)) return full;
    }
  }
  return null;
}

/** Doctor/nurse actually named in remarks ('cannulation by Dr Chang', '*Dr Goh*', 'SN SITTI'). */
export function inferAttending(remarks: string, treatmentText: string, settings: EngineSettings): string | null {
  const text = `${remarks || ""}\n${treatmentText || ""}`;
  const names = doctorShortNames(settings);
  if (names.size > 0) {
    const alternation = Array.from(names.keys()).map(reEscape).join("|");
    for (const m of re(String.raw`(done\s+by\s+)?\b(?:dr|doc|doctor)\.?\s*(` + alternation + String.raw`)\b`, "i").finditer(text)) {
      if (m[1]) continue; // "EXOSOME DONE BY DR RYAN" is about one item, not the attending doctor
      return names.get(m[2].toLowerCase()) ?? null;
    }
  }
  if (re(String.raw`\b(?:sn\.?\s*(?:siti|sitti)|by\s+(?:sn\s*)?(?:siti|sitti)|staff\s+nurse)\b`, "i").test(text)) return NURSE;
  return null;
}

export interface ParsedRoom {
  /** Standard form: "VIP 3", "VIP 2 (sofa)", "Tresure", "Lab". Anything else is kept as written. */
  room: string;
  /** Staff written after a slash ("VIP 5 / Mira"). */
  staff: string;
  /** Set when the room cell says "Postponed" / "Cancelled" instead of a room. */
  status: ApptStatus | null;
}

export function parseRoom(text: string | null | undefined): ParsedRoom {
  const s = text !== null && text !== undefined ? cleanSpaces(String(text)) : "";
  if (!s) return { room: "", staff: "", status: null };
  // "posponed" is how the December 2026 sheet spells it (not in the bot).
  if (re("pos?t?pone[ds]?", "i").fullmatch(s)) return { room: "", staff: "", status: "postponed" };
  if (re("cancel(?:led)?", "i").fullmatch(s)) return { room: "", staff: "", status: "cancelled" };
  const m = re(String.raw`(?i)^(vip\s*\d+(?:\s*(?:bed|sofa))?|tresure|treasure|lab|room\s*\d+)\s*(?:/\s*(.*))?$`).match(s);
  if (m) {
    let room = m[1];
    const vm = re(String.raw`(?i)vip\s*(\d+)\s*(bed|sofa)?`).match(room);
    if (vm) room = `VIP ${vm[1]}` + (vm[2] ? ` (${vm[2].toLowerCase()})` : "");
    else room = pyTitle(pyStrip(room));
    return { room, staff: cleanSpaces(m[2] || ""), status: null };
  }
  return { room: s, staff: "", status: null };
}

// ----------------------------------------------------------------------------- name line

export interface ParsedNameLine {
  name: string;
  altNames: string[];
  agent: string;
  tags: string[];
  refs: string[];
  members: string[];
  /** A treatment written after the name ("NAME - client AO"). */
  trailingTreatment: string;
}

/**
 * The first line of a block: slot number, name, and bracketed notes.
 * "(MJO)" -> tag MJO; "(staff)" -> tag STAFF; "(FOC ...)" -> tag FOC and the rest is the agent; other short
 * names in brackets are the booking agent / referrer ("(amy)", "(amy/ben)").
 */
export function parseNameLine(line: string, catalog: Catalog | null = null): ParsedNameLine {
  let s = SLOT_RE.sub("", line || "");
  s = s.replaceAll("\t", " ");
  const refs = findDocRefs(s);
  const members = findMemberCodes(s);
  const tags: string[] = [];
  let agents: string[] = [];
  const alts: string[] = [];
  for (const gm of BRACKET_GROUP_RE.finditer(s)) {
    const g = gm[0];
    const content = cleanSpaces(g.slice(1, -1));
    if (!content) continue;
    for (const r of findDocRefs(content)) if (!refs.includes(r)) refs.push(r);
    const contentWoRefs = cleanSpaces(stripDocRefs(content));
    if (!contentWoRefs) continue;
    const lc = contentWoRefs.toLowerCase();
    if (lc === "mjo") {
      tags.push("MJO");
    } else if (lc.startsWith("staff")) {
      tags.push("STAFF");
    } else if (lc.startsWith("foc")) {
      tags.push("FOC");
      const rest = cleanSpaces(re(String.raw`(?i)^foc\s*[-:/]?\s*`).sub("", contentWoRefs));
      if (rest) agents.push(rest);
    } else {
      agents.push(contentWoRefs);
      if (!contentWoRefs.includes("/") && pySplit(contentWoRefs).length >= 2) alts.push(contentWoRefs);
    }
  }
  s = stripBrackets(stripDocRefs(s));
  if (re(String.raw`\bmjo\b`, "i").test(s) && !tags.includes("MJO")) {
    tags.push("MJO");
    s = re(String.raw`(?i)\bmjo\b`).sub(" ", s);
  }
  let trailingTreatment = "";
  const cm = re(String.raw`(?i)^(.*?)\s*-\s*client\b\s*(.*)$`).match(s);
  if (cm) {
    trailingTreatment = cleanSpaces(cm[2]);
    if (alts.length > 0) {
      s = alts.shift() as string;
      const taken = s;
      agents = agents.filter((a) => a !== taken);
    } else {
      s = cleanSpaces(cm[1]);
    }
    agents.unshift(cleanSpaces(cm[1]));
  }
  s = cleanSpaces(s.replaceAll(".", " "));
  s = pyStrip(s, " -*:");
  const parts = re(String.raw`\s*-\s+|\s+-\s*`).split(s);
  if (parts.length > 1 && catalog !== null) {
    const tail = parts[parts.length - 1];
    const res = catalog.normalize(tail);
    if (res.codes.length > 0 && res.unknown.length === 0) {
      trailingTreatment = cleanSpaces(`${trailingTreatment} ${tail}`);
      s = parts.slice(0, -1).join(" ");
    }
  }
  s = pyStrip(cleanSpaces(s), " -*:");
  return {
    name: s,
    altNames: alts,
    agent: uniq(agents.filter((a) => a)).join("; "),
    tags: uniq(tags),
    refs,
    members,
    trailingTreatment,
  };
}

// ----------------------------------------------------------------------------- block parsing

export type BlockField = "name" | "nric" | "time" | "treatment" | "package" | "remarks" | "date" | "doctor" | "room" | "agent";

/** Split a block into its labelled fields (lines before the first label are the name). */
export function blockFields(text: string): Record<BlockField, string[]> {
  const fields: Record<BlockField, string[]> = {
    name: [], nric: [], time: [], treatment: [], package: [], remarks: [],
    date: [], doctor: [], room: [], agent: [],
  };
  let current: BlockField | null = null;
  const rawLines = (text || "").replaceAll("\r", "\n").split("\n");
  const lines: string[] = [];
  for (const raw of rawLines) lines.push(...re(String.raw`(?i)(?<=\S)\s*(?=\bremarks?\s*:)`).split(raw));
  for (const line of lines) {
    if (isBlank(line)) continue;
    let m = CORE_LABEL_RE.match(line);
    if (m) {
      const label = m[1].toLowerCase();
      const value = m[2];
      if (label.startsWith("nric") || label.startsWith("passport") || label.startsWith("ic")) current = "nric";
      else if (label.startsWith("time")) current = "time";
      else if (label.startsWith("treatment")) current = "treatment";
      else if (label.startsWith("package")) current = "package";
      else current = "remarks";
      if (!isBlank(value)) fields[current].push(pyStrip(value));
      continue;
    }
    m = EXTRA_LABEL_RE.match(line);
    if (m) {
      const label = m[1].toLowerCase();
      current = label === "dr" ? "doctor" : label === "customer" ? "name" : (label as BlockField);
      if (!isBlank(m[2])) fields[current].push(pyStrip(m[2]));
      continue;
    }
    fields[current === null ? "name" : current].push(pyStrip(line));
  }
  return fields;
}

function cleanValue(v: string): string {
  return pyStrip(cleanSpaces(v), " .-*:\t");
}

/**
 * Parse one appointment block. Returns null for empty template blocks.
 * @param today only used when the block itself carries a "Date:" line
 */
export function parseBlock(
  text: string,
  catalog: Catalog,
  settings: EngineSettings,
  listDoctor: string | null = null,
  today: IsoDate = todayIn(),
): ParsedAppt | null {
  const fields = blockFields(text);
  const nameLine = fields.name.length > 0 ? fields.name[0] : "";
  const extraNameLines = fields.name.slice(1);
  const nm: ParsedNameLine = nameLine
    ? parseNameLine(nameLine, catalog)
    : { name: "", altNames: [], agent: "", tags: [], refs: [], members: [], trailingTreatment: "" };
  const nricVal = cleanValue(fields.nric.join(" "));
  const timeText = cleanValue(fields.time.join(" "));
  const treatmentText = cleanValue(fields.treatment.join(" "));
  const packageText = cleanValue(fields.package.join(" "));
  const remarks = cleanValue([...fields.remarks, ...extraNameLines].join(" "));
  if (![nm.name, timeText, treatmentText, packageText, remarks, nricVal, nm.trailingTreatment].some((v) => v)) {
    return null;
  }

  const p = newParsedAppt({ rawText: pyStrip(text) });
  p.customerName = nm.name;
  p.altNames = nm.altNames;
  p.agent = nm.agent || cleanValue(fields.agent.join(" "));
  p.tags = [...nm.tags];
  p.timeText = timeText;
  p.timeStart = parseTime(timeText);
  p.packageText = packageText;
  p.remarks = remarks;
  p.listDoctor = listDoctor;

  const nricM = NRIC_RE.search(nricVal) ?? NRIC_RE.search(text);
  if (nricM) p.nric = nricM[0];
  else if (nricVal && re(String.raw`[A-Za-z]{0,2}\d{6,10}`).fullmatch(nricVal.replaceAll(" ", ""))) {
    p.nric = nricVal.replaceAll(" ", "");
  }

  const refs = findDocRefs(text, settings.homeDocPrefixes);
  for (const r of nm.refs) {
    for (const x of findDocRefs(r, settings.homeDocPrefixes)) if (!refs.includes(x)) refs.push(x);
  }
  p.docRefs = refs;
  const members = findMemberCodes(text);
  p.memberCode = members.length > 0 ? members[0] : "";

  let tText = treatmentText;
  if (nm.trailingTreatment) {
    tText = tText ? cleanSpaces(`${tText}, ${nm.trailingTreatment}`) : nm.trailingTreatment;
  }
  if (catalog.normalize(tText).items.length === 0 && packageText) {
    // Treatment left blank but the Package field names it ("Package: AO-HSCMW-KPMG-DO01706").
    if (catalog.normalize(packageText).codes.length > 0) tText = cleanSpaces(`${tText} ${packageText}`);
  }
  p.treatmentText = tText;
  const res = catalog.normalize(tText, packageText);
  p.items = [...res.items];
  const existing = p.items.filter((i) => i.code).map((i) => i.code as string);
  p.items.push(...catalog.extractRemarkItems(remarks, existing));
  const unknown = p.items.filter((i) => !i.code).map((i) => i.raw);
  if (unknown.length > 0) addReview(p, "Unrecognised treatment: " + unknown.join(", "));
  if (p.items.length === 0) addReview(p, "No treatment recorded");
  if (!p.customerName) {
    p.customerName = "(no name)";
    addReview(p, "No customer name");
  } else if (re(String.raw`\bfriend\b`, "i").test(p.customerName)) {
    addReview(p, "Customer not named (friend of another customer)");
  }

  for (const [pat, status] of STATUS_PATTERNS) {
    if (pat.test(remarks)) {
      p.status = status;
      break;
    }
  }

  let attending = inferAttending(remarks, treatmentText, settings);
  if (fields.doctor.length > 0) attending = canonicalDoctor(fields.doctor.join(" "), settings) || attending;
  p.doctor = attending || listDoctor;
  if (fields.room.length > 0) {
    const r = parseRoom(fields.room.join(" "));
    p.room = r.room;
    p.roomStaff = r.staff;
    if (r.status) p.status = r.status;
  }
  if (fields.date.length > 0) p.apptDate = parseDateExpr(fields.date.join(" "), today);
  return p;
}

function isLabelFragment(text: string): boolean {
  return !pyStrip(text).includes("\n") && CORE_LABEL_RE.match(text) !== null;
}

/** A one-line cell that is not an appointment ("VIP 3 12pm for video shooting"): kept as a day note. */
function looksLikeNote(text: string, catalog: Catalog): boolean {
  const t = pyStrip(text);
  if (t.includes("\n") || CORE_LABEL_RE.match(t) || SLOT_RE.match(t)) return false;
  const hasTime = parseTime(t) !== null;
  const hasTreatment = catalog.normalize(stripDocRefs(t)).codes.length > 0;
  return !(hasTime && hasTreatment);
}

// ----------------------------------------------------------------------------- workbook import

export interface WorkbookImport {
  appointments: ParsedAppt[];
  /** One-line cells that are not appointments, as "YYYY-MM-DD <list>: <text>". */
  notes: string[];
  warnings: string[];
  /** The day of every sheet that was read (also days with no appointments). */
  dates: IsoDate[];
  year: number | null;
  month: number | null;
}

export interface ImportWorkbookOptions {
  /** The upload's file name: the month and year are read from it ("Oct 2026.xlsx"). */
  filename?: string | null;
  year?: number | null;
  month?: number | null;
  /** Only used to guess the year when neither the file name nor the caller gives one. Default: today in KL. */
  today?: IsoDate;
}

/** `Path(name).stem` */
function fileStem(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot > 0 && dot < base.length - 1 ? base.slice(0, dot) : base;
}

/** [year, month] read from a file name such as "Oct 2026.xlsx" or "appt 2026-11.xlsx". */
export function ymFromFilename(name: string | null | undefined): [number | null, number | null] {
  if (!name) return [null, null];
  const s = fileStem(name).toLowerCase();
  let year: number | null = null;
  let m = re(String.raw`(20\d{2})`).search(s);
  if (m) year = pyInt(m[1]);
  let month: number | null = null;
  for (let i = 1; i <= 12; i += 1) {
    if (re(String.raw`\b` + monthAbbr(i).toLowerCase()).test(s) || s.includes(monthName(i).toLowerCase())) {
      month = i;
      break;
    }
  }
  if (month === null) {
    m = re(String.raw`20\d{2}[-_ ](\d{1,2})\b`).search(s);
    if (m && pyInt(m[1]) >= 1 && pyInt(m[1]) <= 12) month = pyInt(m[1]);
  }
  return [year, month];
}

/** (digits, weekday index, explicit [day, month]) from a sheet title like '110 (Thu)'. */
function sheetDayCandidates(title: string): [string | null, number | null, [number, number] | null] {
  // A public holiday's tab is marked "PH 2512 (Fri)" (December 2026 sheet; not in the bot): still that day.
  const t = pyStrip(title).replace(/^PH\b\s*/i, "");
  let wd: number | null = null;
  let m = re(String.raw`\(\s*([A-Za-z]{3})`).search(t);
  if (m) wd = WEEKDAY_IDX.get(m[1].toLowerCase()) ?? null;
  m = re(String.raw`\s*(\d{1,2})\s*[./-]\s*(\d{1,2})\b`).match(t);
  if (m) return [null, wd, [pyInt(m[1]), pyInt(m[2])]];
  m = re(String.raw`\s*(\d{1,4})\b`).match(t);
  return [m ? m[1] : null, wd, null];
}

/**
 * The date a sheet tab stands for. Tabs are named day + month without a separator ("110 (Thu)" = 1 Oct,
 * "2710 (Tue)" = 27 Oct); the weekday in brackets settles ambiguous ones ("111" = 1 Nov or 11 Jan).
 */
export function sheetDate(title: string, year: number, month: number): IsoDate | null {
  const [digits, wd, explicit] = sheetDayCandidates(title);
  const candidates: IsoDate[] = [];
  const add = (y: number, mo: number, d: number) => {
    const date = safeDate(y, mo, d);
    if (date) candidates.push(date);
  };
  if (explicit) {
    add(year, explicit[1], explicit[0]);
  } else if (digits) {
    const cps = Array.from(digits);
    for (const suffix of [String(month).padStart(2, "0"), String(month)]) {
      if (digits.endsWith(suffix) && cps.length > suffix.length) {
        add(year, month, pyInt(cps.slice(0, -suffix.length).join("")));
      }
    }
    if (candidates.length === 0 && cps.length <= 2) add(year, month, pyInt(digits));
  }
  for (const c of candidates) {
    if (wd === null || weekday(c) === wd) return c;
  }
  return candidates.length > 0 && wd === null ? candidates[0] : null;
}

/** The [year, month] under which the most tab names read as dates with the right weekday. */
export function inferYearMonth(titles: string[], yearHint: number | null, today: IsoDate): [number, number] | null {
  const ty = Number(today.slice(0, 4));
  const years = yearHint ? [yearHint] : [ty, ty - 1, ty + 1];
  let best: [number, number] | null = null;
  let bestScore = 0;
  for (const y of years) {
    for (let mo = 1; mo <= 12; mo += 1) {
      let score = 0;
      for (const t of titles) {
        if (sheetDate(t, y, mo) !== null && sheetDayCandidates(t)[1] !== null) score += 1;
      }
      if (score > bestScore) {
        best = [y, mo];
        bestScore = score;
      }
    }
  }
  return best;
}

interface HeaderColumn {
  colIdx: number;
  listDoctor: string;
  roomCol: number | null;
  note: string;
}

/** The header row is the first of the top 15 rows with a doctor / nurse name in it. */
function findHeader(rows: Cell[][], settings: EngineSettings): [number | null, HeaderColumn[]] {
  const limit = Math.min(rows.length, 15);
  for (let rIdx = 0; rIdx < limit; rIdx += 1) {
    const cols: HeaderColumn[] = [];
    const cells = rows[rIdx].map((v) => (v !== null ? cleanSpaces(pyStr(v)) : ""));
    for (let cIdx = 0; cIdx < cells.length; cIdx += 1) {
      const val = cells[cIdx];
      if (!val || val.toLowerCase() === "room") continue;
      const doc = re(String.raw`(?i)\b(dr\.?|doctor|nurse)\b`).test(val) ? canonicalDoctor(val, settings) : null;
      if (doc) {
        const roomCol = cIdx + 1 < cells.length && cells[cIdx + 1].toLowerCase().startsWith("room") ? cIdx + 1 : null;
        const nm = re(String.raw`\(([^)]*)\)`).search(val);
        cols.push({ colIdx: cIdx, listDoctor: doc, roomCol, note: nm ? pyStrip(nm[1]) : "" });
      }
    }
    if (cols.length > 0) return [rIdx, cols];
  }
  return [null, []];
}

/**
 * Read every visible day sheet of an appointment workbook.
 *
 * Each appointment gets a `sourceKey` = `xlsx:<date>:<list doctor>:<name key>:<start time>`, which is what
 * makes re-importing the same sheet an update instead of a duplicate. A second entry with the same key in one
 * workbook is skipped with a warning.
 */
export function importSheets(
  sheets: SheetData[],
  catalog: Catalog,
  settings: EngineSettings,
  opts: ImportWorkbookOptions = {},
): WorkbookImport {
  const today = opts.today ?? todayIn();
  const result: WorkbookImport = { appointments: [], notes: [], warnings: [], dates: [], year: null, month: null };
  const visible = sheets.filter((ws) => ws.state === "visible");
  const [fy, fm] = ymFromFilename(opts.filename);
  let year = opts.year || fy;
  let month = opts.month || fm;
  if (!(year && month)) {
    const inferred = inferYearMonth(visible.map((ws) => ws.title), year, today);
    if (inferred) [year, month] = inferred;
  }
  if (!(year && month)) {
    result.warnings.push("Could not work out the month/year of this workbook.");
    return result;
  }
  result.year = year;
  result.month = month;
  const seenKeys = new Set<string>();
  for (const ws of visible) {
    const d = sheetDate(ws.title, year, month);
    if (d === null) {
      result.warnings.push(`Skipped sheet '${ws.title}': cannot read the date from its name.`);
      continue;
    }
    const rows = ws.rows;
    const [headerIdx, columns] = findHeader(rows, settings);
    if (headerIdx === null) {
      result.warnings.push(`Skipped sheet '${ws.title}': no doctor header row found.`);
      continue;
    }
    result.dates.push(d);
    for (const { colIdx, listDoctor, roomCol } of columns) {
      interface Block {
        row: number;
        parts: string[];
        roomText: string;
      }
      const blocks: Block[] = [];
      let openBlock: Block | null = null;
      for (let r = headerIdx + 1; r < rows.length; r += 1) {
        const row = rows[r];
        const val = colIdx < row.length ? row[colIdx] : null;
        const text = val !== null ? pyStrip(pyStr(val)) : "";
        if (!text) continue;
        const roomVal = roomCol !== null && roomCol < row.length ? row[roomCol] : null;
        const roomText = roomVal !== null ? pyStrip(pyStr(roomVal)) : "";
        // A block typed across several cells: label-only cells belong to the block above.
        if (isLabelFragment(text) && openBlock !== null) {
          openBlock.parts.push(text);
          continue;
        }
        if (looksLikeNote(text, catalog)) {
          result.notes.push(`${d} ${listDoctor}: ${cleanSpaces(text)}`);
          openBlock = null;
          continue;
        }
        openBlock = { row: r, parts: [text], roomText };
        blocks.push(openBlock);
      }
      for (const block of blocks) {
        const p = parseBlock(block.parts.join("\n"), catalog, settings, listDoctor, today);
        if (p === null) continue;
        p.apptDate = d;
        const room = parseRoom(block.roomText);
        if (room.room || room.staff) {
          p.room = room.room || p.room;
          p.roomStaff = room.staff || p.roomStaff;
        }
        if (room.status) p.status = room.status;
        p.source = "xlsx";
        p.sheetRef = `${ws.title}!${columnLetter(colIdx + 1)}${block.row + 1}`;
        const key = `xlsx:${d}:${listDoctor}:${nameKey(p.customerName)}:${p.timeStart || ""}`;
        if (seenKeys.has(key)) {
          result.warnings.push(`Duplicate entry skipped: ${p.customerName} on ${d} (${p.sheetRef})`);
          continue;
        }
        seenKeys.add(key);
        p.sourceKey = key;
        result.appointments.push(p);
      }
    }
  }
  return result;
}

/** Read an appointment workbook (.xlsx bytes). See `importSheets`. */
export async function importWorkbook(
  data: WorkbookData,
  catalog: Catalog,
  settings: EngineSettings,
  opts: ImportWorkbookOptions = {},
): Promise<WorkbookImport> {
  return importSheets(await loadWorkbook(data), catalog, settings, opts);
}

/** True when the workbook looks like the MJ appointment sheet (blocks with "NRIC/Passport" or "Treatment:"). */
export function looksLikeAppointmentSheets(sheets: SheetData[]): boolean {
  const marker = re(String.raw`(?i)nric\s*/\s*passport|treatment\s*:`);
  for (const ws of sheets.slice(0, 5)) {
    for (const row of ws.rows.slice(0, 15)) {
      for (const v of row) {
        if (typeof v === "string" && marker.test(v)) return true;
      }
    }
  }
  return false;
}

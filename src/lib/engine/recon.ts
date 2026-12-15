/**
 * Appointment <-> DO reconciliation engine (pure: no database, no UI).
 *
 * Every treatment item on a performed appointment should be covered by a delivered unit on a DO line
 * for the same customer and a compatible product, keyed within a date window. Passes, in order:
 *
 *   0. manual matches confirmed by CS
 *   0b. DO no.   - the DO number written on the appointment is a DO in the listing with that product
 *                  (only the per-DO export carries DO numbers; not in the bot). The name and the date
 *                  window are not asked: the number is the link.
 *   1. strict    - name score >= nameStrict, primary product
 *   2. shared DO - appointment shares a DO no. (e.g. HSCMW-KPMG-DO01733) with an appointment already
 *                  matched to a document -> other family members/friends billed under one name
 *   3. fuzzy     - name score >= nameFuzzy (spelling differences)
 *   4. related   - related product (e.g. "plaqx" keyed as CHOLESTEROL THERAPY)
 *   5. pending   - the bill exists but the unit is still undelivered (qty left / package balance)
 *                  -> DO NOT ISSUED for a treatment that was done
 * Whatever is left is classified (missing DO, out of scope, duplicate entry, ...).
 *
 * The result is deterministic: the same inputs always give the same output.
 */
import type { Catalog } from "./catalog";
import { addDays, diffDays, strftime, type IsoDate } from "./dates";
import { cmpStr, pyRound, pyTitle, uniq } from "./pyre";
import { businessDaysAfter, DEFAULT_SETTINGS, doDueDate, NOT_PERFORMED_STATUSES, type EngineSettings } from "./settings";
import { isHomeRef, nameScore, nameVariants } from "./textnorm";

// Item statuses
export const MATCHED = "MATCHED";
export const MATCHED_REF = "MATCHED_REF";
export const MATCHED_FUZZY = "MATCHED_FUZZY";
export const MATCHED_SUBST = "MATCHED_SUBST";
export const MATCHED_MANUAL = "MATCHED_MANUAL";
/** The DO number on the appointment is a DO in the listing (per-DO export only; not in the bot). */
export const MATCHED_DO = "MATCHED_DO";
export const PENDING_DO = "PENDING_DO";
export const MISSING_DO = "MISSING_DO";
export const POSSIBLE_DUP = "POSSIBLE_DUP";
export const SUGGESTED = "SUGGESTED";
export const UNKNOWN_TREATMENT = "UNKNOWN_TREATMENT";
export const NO_PRODUCT_MAP = "NO_PRODUCT_MAP";
export const NO_DO_REQUIRED = "NO_DO_REQUIRED";
export const OUT_OF_SCOPE = "OUT_OF_SCOPE";
export const OTHER_OUTLET = "OTHER_OUTLET";
export const NOT_PERFORMED = "NOT_PERFORMED";
export const NOT_COVERED = "NOT_COVERED";
export const RESOLVED = "RESOLVED";
export const STAFF_NO_DO = "STAFF_NO_DO";
export const FOC_NO_DO = "FOC_NO_DO";
export const AWAITING_DO = "AWAITING_DO";

// DO line statuses
export const DO_NO_APPT = "DO_NO_APPT";
export const RETAIL = "RETAIL";
export const NO_PRODUCT_DOC = "NO_PRODUCT_DOC";
export const PACKAGE_BALANCE = "PACKAGE_BALANCE";
export const LINE_RESOLVED = "LINE_RESOLVED";

export type ItemStatus =
  | typeof MATCHED | typeof MATCHED_REF | typeof MATCHED_FUZZY | typeof MATCHED_SUBST | typeof MATCHED_MANUAL
  | typeof MATCHED_DO | typeof PENDING_DO | typeof MISSING_DO | typeof POSSIBLE_DUP | typeof SUGGESTED | typeof UNKNOWN_TREATMENT
  | typeof NO_PRODUCT_MAP | typeof NO_DO_REQUIRED | typeof OUT_OF_SCOPE | typeof OTHER_OUTLET
  | typeof NOT_PERFORMED | typeof NOT_COVERED | typeof RESOLVED | typeof STAFF_NO_DO | typeof FOC_NO_DO
  | typeof AWAITING_DO;

export type LineStatus =
  | typeof DO_NO_APPT | typeof RETAIL | typeof NO_PRODUCT_DOC | typeof PACKAGE_BALANCE | typeof LINE_RESOLVED;

/** ok = tallies; action = money at risk; wait = inside the grace period; review = a person should look; na = not checked. */
export type StatusGroup = "ok" | "action" | "wait" | "review" | "na";

export interface StatusInfo {
  emoji: string;
  label: string;
  group: StatusGroup;
}

export const STATUS_INFO: Record<ItemStatus | LineStatus, StatusInfo> = {
  [MATCHED]: { emoji: "✅", label: "DO found", group: "ok" },
  [MATCHED_REF]: { emoji: "✅", label: "DO found via shared DO no.", group: "ok" },
  [MATCHED_MANUAL]: { emoji: "✅", label: "DO matched manually", group: "ok" },
  [MATCHED_DO]: { emoji: "✅", label: "DO found by DO no.", group: "ok" },
  [MATCHED_FUZZY]: { emoji: "🟡", label: "DO found - name spelt differently", group: "review" },
  [MATCHED_SUBST]: { emoji: "🟡", label: "DO found - different product keyed", group: "review" },
  [PENDING_DO]: { emoji: "⏳", label: "Billed but DO not issued", group: "action" },
  [MISSING_DO]: { emoji: "❌", label: "No DO found", group: "action" },
  [AWAITING_DO]: { emoji: "🕒", label: "Awaiting DO - CS still within the working-day grace", group: "wait" },
  [SUGGESTED]: { emoji: "🔎", label: "No exact DO - possible match, please confirm", group: "review" },
  [POSSIBLE_DUP]: { emoji: "♻️", label: "Possible duplicate / rescheduled entry", group: "review" },
  [UNKNOWN_TREATMENT]: { emoji: "❓", label: "Treatment not recognised", group: "review" },
  [STAFF_NO_DO]: { emoji: "👤", label: "Staff treatment - no DO", group: "review" },
  [FOC_NO_DO]: { emoji: "🎁", label: "FOC treatment - no DO", group: "review" },
  [NO_PRODUCT_MAP]: { emoji: "➖", label: "No product code mapped - cannot verify", group: "na" },
  [NO_DO_REQUIRED]: { emoji: "➖", label: "No DO required (consultation)", group: "na" },
  [OUT_OF_SCOPE]: { emoji: "➖", label: "Billed by other entity (e.g. MJO)", group: "na" },
  [OTHER_OUTLET]: { emoji: "➖", label: "Package from another outlet", group: "na" },
  [NOT_PERFORMED]: { emoji: "➖", label: "Cancelled / postponed / no-show", group: "na" },
  [NOT_COVERED]: { emoji: "📭", label: "Newer/older than the uploaded DO listing", group: "na" },
  [RESOLVED]: { emoji: "☑️", label: "Resolved by CS", group: "na" },
  [DO_NO_APPT]: { emoji: "📄", label: "Treatment DO without appointment", group: "review" },
  [RETAIL]: { emoji: "🛍", label: "Retail / non-treatment item", group: "na" },
  [NO_PRODUCT_DOC]: { emoji: "📄", label: "Bill without product lines", group: "na" },
  [PACKAGE_BALANCE]: { emoji: "📦", label: "Package balance (not yet used)", group: "na" },
  [LINE_RESOLVED]: { emoji: "☑️", label: "Acknowledged by CS", group: "na" },
};

/** The group a status belongs to ("na" for anything unknown). */
export function statusGroup(status: string): StatusGroup {
  return (STATUS_INFO as Record<string, StatusInfo | undefined>)[status]?.group ?? "na";
}

/** What CS can decide about an exception. `manual_match` / `reject_match` point at a DO line. */
export const RESOLUTION_LABELS = {
  do_issued: "DO issued now",
  not_done: "Treatment not done",
  foc: "FOC approved (no DO)",
  other_outlet: "Billed at other outlet",
  duplicate: "Duplicate entry",
  no_do_needed: "No DO needed",
  manual_match: "Matched manually",
  reject_match: "Not a match",
  acknowledged: "Acknowledged",
  other: "Other",
} as const;

export type ResolutionKind = keyof typeof RESOLUTION_LABELS;

function resolutionLabel(resolution: string, fallback: string): string {
  return (RESOLUTION_LABELS as Record<string, string | undefined>)[resolution] ?? fallback;
}

/** An appointment as the recon sees it. */
export interface RAppt {
  id: number;
  apptDate: IsoDate;
  customerName: string;
  /** `nameVariants(customerName, altNames)` */
  keys: string[];
  timeStart: string | null;
  memberCode: string;
  doctor: string;
  listDoctor: string;
  room: string;
  agent: string;
  tags: string[];
  docRefs: string[];
  status: string;
  remarks: string;
  treatmentText: string;
  packageText: string;
  needsReview: boolean;
  reviewNotes: string;
  source: string;
  sheetRef: string;
}

/** One treatment on an appointment. */
export interface RItem {
  id: number;
  appt: RAppt;
  /** Catalog code, or null when the treatment was not recognised. */
  code: string | null;
  raw: string;
  sessionNo: number | null;
  sessionTotal: number | null;
  fromRemarks: boolean;
}

/** One line of the DO listing. */
export interface RLine {
  id: number;
  lineKey: string;
  docNo: string;
  memberCode: string;
  customerName: string;
  /** `nameVariants(customerName)` */
  keys: string[];
  trxnDate: IsoDate;
  productCode: string | null;
  productName: string | null;
  /** Units delivered (qty + FOC), rounded. */
  delivered: number;
  /** Units still to deliver (qty left + FOC left), rounded. */
  pending: number;
  deliveryStatus: string;
  doNo: string | null;
  /** Delivered units not linked to an appointment. Working state: set by `runRecon` on its own copy. */
  remainingDelivered: number;
  remainingPending: number;
}

/** A decision recorded by CS. Active resolutions are applied on every run. */
export interface Resolution {
  target: "item" | "do_line";
  resolution: string;
  appointmentId: number | null;
  treatmentCode: string | null;
  doLineKey: string | null;
  note: string;
  resolvedBy: string | null;
  resolvedAt: string;
}

export interface ItemResult {
  item: RItem;
  status: ItemStatus;
  /** The DO line it was matched to (or, for SUGGESTED, the candidate). */
  line: RLine | null;
  /** DO date minus appointment date. */
  lagDays: number | null;
  /** Name score of the match (0-100). */
  score: number | null;
  reason: string;
  /** Nearby DO lines for the same customer (context for a person reviewing). */
  hints: string[];
  dueDate: IsoDate | null;
  resolution: Resolution | null;
  suggestion: { lineKey: string; source: string } | null;
}

export interface LineResult {
  line: RLine;
  status: LineStatus;
  /** Units this result is about (unlinked delivered units, or the undelivered balance). */
  units: number;
  /** "treatment" | "retail" | "none" */
  kind: string;
  reason: string;
  resolution: Resolution | null;
}

/** Date ranges covered by the uploaded DO listings (merged). */
export interface Coverage {
  intervals: Array<[IsoDate, IsoDate]>;
  lastUploadAt: string | null;
  lastUploadFile: string | null;
}

export interface ReconResult {
  start: IsoDate;
  end: IsoDate;
  generatedAt: string;
  /** One result per appointment treatment in [start, end], ordered by date, time, appointment, item. */
  items: ItemResult[];
  /** DO lines dated in [start, end] with unlinked delivered units or an undelivered balance. */
  lines: LineResult[];
  appts: RAppt[];
  coverage: Coverage;
  aiUsed: boolean;
  graceDays: number;
}

export interface ReconInput {
  /** Kept for symmetry with the bot; the engine reads appointments through `items[].appt`. */
  appts?: RAppt[];
  /** Order matters for tie-breaks: pass items ordered by id. May include context before `start`. */
  items: RItem[];
  lines: RLine[];
  resolutions: Resolution[];
  catalog: Catalog;
  settings: EngineSettings;
  start: IsoDate;
  end: IsoDate;
  coverage: Coverage;
  /** Timestamp to stamp on the result (ISO). Default: now. */
  now?: string;
}

// ----------------------------------------------------------------------------- constructors

type RApptInit = Pick<RAppt, "id" | "apptDate" | "customerName"> & Partial<RAppt> & { altNames?: readonly string[] };

export function makeRAppt(init: RApptInit): RAppt {
  const { altNames, ...rest } = init;
  return {
    keys: nameVariants(init.customerName, altNames),
    timeStart: null,
    memberCode: "",
    doctor: "",
    listDoctor: "",
    room: "",
    agent: "",
    tags: [],
    docRefs: [],
    status: "scheduled",
    remarks: "",
    treatmentText: "",
    packageText: "",
    needsReview: false,
    reviewNotes: "",
    source: "",
    sheetRef: "",
    ...rest,
  };
}

export function makeRItem(init: Pick<RItem, "id" | "appt" | "code"> & Partial<RItem>): RItem {
  return { raw: "", sessionNo: null, sessionTotal: null, fromRemarks: false, ...init };
}

type RLineInit = Pick<RLine, "id" | "lineKey" | "docNo" | "customerName" | "trxnDate"> &
  Partial<Omit<RLine, "delivered" | "pending">> & {
    /** Either give `delivered` / `pending`, or the four quantities of the listing. */
    delivered?: number;
    pending?: number;
    qtyDelivered?: number;
    qtyLeft?: number;
    focDelivered?: number;
    focLeft?: number;
  };

export function makeRLine(init: RLineInit): RLine {
  const { qtyDelivered, qtyLeft, focDelivered, focLeft, ...rest } = init;
  const delivered = init.delivered ?? pyRound((qtyDelivered ?? 0) + (focDelivered ?? 0));
  const pending = init.pending ?? pyRound((qtyLeft ?? 0) + (focLeft ?? 0));
  return {
    memberCode: "",
    keys: nameVariants(init.customerName),
    productCode: null,
    productName: null,
    deliveryStatus: "",
    doNo: null,
    ...rest,
    delivered,
    pending,
    remainingDelivered: delivered,
    remainingPending: pending,
  };
}

export function makeResolution(init: Pick<Resolution, "target" | "resolution"> & Partial<Resolution>): Resolution {
  return { appointmentId: null, treatmentCode: null, doLineKey: null, note: "", resolvedBy: null, resolvedAt: "", ...init };
}

/** "3/6", "#5" or "" - the session note of an item. */
export function itemSession(item: Pick<RItem, "sessionNo" | "sessionTotal">): string {
  if (!item.sessionNo) return "";
  return item.sessionTotal ? `${item.sessionNo}/${item.sessionTotal}` : `#${item.sessionNo}`;
}

// ----------------------------------------------------------------------------- coverage

/** Merge upload date ranges (touching or overlapping ranges become one). */
export function mergeCoverage(
  ranges: Array<[IsoDate, IsoDate]>,
  lastUploadAt: string | null = null,
  lastUploadFile: string | null = null,
): Coverage {
  const sorted = [...ranges].sort((a, b) => cmpStr(a[0], b[0]));
  const intervals: Array<[IsoDate, IsoDate]> = [];
  for (const [a, b] of sorted) {
    const prev = intervals[intervals.length - 1];
    if (prev && diffDays(a, prev[1]) <= 1) {
      if (b > prev[1]) prev[1] = b;
    } else {
      intervals.push([a, b]);
    }
  }
  return { intervals, lastUploadAt, lastUploadFile };
}

export function coverageStart(c: Coverage): IsoDate | null {
  return c.intervals.reduce<IsoDate | null>((min, [a]) => (min === null || a < min ? a : min), null);
}

export function coverageEnd(c: Coverage): IsoDate | null {
  return c.intervals.reduce<IsoDate | null>((max, [, b]) => (max === null || b > max ? b : max), null);
}

export function coverageCovers(c: Coverage, d: IsoDate): boolean {
  return c.intervals.some(([a, b]) => a <= d && d <= b);
}

/** End of the uploaded DO-listing date range that contains d. */
export function coverageEndFor(c: Coverage, d: IsoDate): IsoDate | null {
  for (const [a, b] of c.intervals) if (a <= d && d <= b) return b;
  return null;
}

// ----------------------------------------------------------------------------- helpers

/** DO due date if the uploaded DO listing doesn't yet run `doGraceDays` working days past the treatment. */
function notDueYet(apptDate: IsoDate, coverage: Coverage, settings: EngineSettings): IsoDate | null {
  if (settings.doGraceDays <= 0) return null;
  const end = coverageEndFor(coverage, apptDate);
  if (end === null || businessDaysAfter(settings, apptDate, end) >= settings.doGraceDays) return null;
  return doDueDate(settings, apptDate);
}

/** "Tresure" when the package / remarks / agent say the package was sold by another entity. */
function outletKeyword(a: RAppt, settings: EngineSettings): string | null {
  const text = `${a.packageText} ${a.remarks} ${a.agent}`.toLowerCase();
  for (const kw of settings.otherOutletKeywords) {
    if (kw && text.includes(kw)) return pyTitle(kw);
  }
  return null;
}

/** "treatment" (counts against appointments), "retail" (does not) or "none" (bill without product lines). */
export function productKind(productCode: string | null, catalog: Catalog, settings: EngineSettings): string {
  if (!productCode) return "none";
  if (catalog.treatmentForProduct(productCode)) return "treatment";
  const pc = productCode.toUpperCase();
  return settings.treatmentProductPrefixes.some((p) => pc.startsWith(p)) ? "treatment" : "retail";
}

/**
 * The date ranges to load for a recon of [start, end]: appointments from 60 days earlier (context for
 * duplicates and shared DO numbers), DO lines from a year before that (package purchases) to a week after.
 */
export function reconInputWindow(
  start: IsoDate,
  end: IsoDate,
  settings: EngineSettings,
): { apptFrom: IsoDate; apptTo: IsoDate; lineFrom: IsoDate; lineTo: IsoDate } {
  const contextStart = addDays(start, -60);
  return {
    apptFrom: contextStart,
    apptTo: end,
    lineFrom: addDays(contextStart, -settings.matchEarlyDaysPackage),
    lineTo: addDays(end, settings.matchLateDays),
  };
}

type SortKey = [number, number, number, number, string];

function cmpKeyDesc(a: SortKey, b: SortKey): number {
  for (let i = 0; i < 4; i += 1) {
    const x = a[i] as number;
    const y = b[i] as number;
    if (x !== y) return y - x;
  }
  return cmpStr(b[4], a[4]);
}

function newResult(item: RItem, status: ItemStatus, extra: Partial<ItemResult> = {}): ItemResult {
  return {
    item,
    status,
    line: null,
    lagDays: null,
    score: null,
    reason: "",
    hints: [],
    dueDate: null,
    resolution: null,
    suggestion: null,
    ...extra,
  };
}

// ----------------------------------------------------------------------------- the engine

/** Match items (context may include appointments before `start`); report only [start, end]. Inputs are not modified. */
export function runRecon(input: ReconInput): ReconResult {
  const { items, resolutions, catalog, settings, start, end, coverage } = input;
  const now = input.now ?? new Date().toISOString();
  // Work on copies: the remaining-unit counters are consumed as lines get linked.
  const lines: RLine[] = input.lines.map((ln) => ({ ...ln, remainingDelivered: ln.delivered, remainingPending: ln.pending }));
  const linesByProduct = new Map<string, RLine[]>();
  for (const ln of lines) {
    if (!ln.productCode) continue;
    const list = linesByProduct.get(ln.productCode);
    if (list) list.push(ln);
    else linesByProduct.set(ln.productCode, [ln]);
  }
  for (const list of linesByProduct.values()) {
    list.sort((x, y) => cmpStr(x.trxnDate, y.trxnDate) || cmpStr(x.lineKey, y.lineKey));
  }
  const lineByKey = new Map<string, RLine>(lines.map((ln) => [ln.lineKey, ln]));

  const itemRes = new Map<string, Resolution>();
  const lineRes = new Map<string, Resolution>();
  const manualPairs: Array<[number, string, string]> = [];
  const rejected = new Set<string>();
  const tripleKey = (apptId: number, code: string, lineKey: string) => `${apptId}\u0000${code}\u0000${lineKey}`;
  for (const r of resolutions) {
    if (r.target === "item" && r.appointmentId !== null && r.appointmentId !== undefined) {
      const key = `${r.appointmentId}|${r.treatmentCode || ""}`;
      if (r.resolution === "manual_match" && r.doLineKey) manualPairs.push([r.appointmentId, r.treatmentCode || "", r.doLineKey]);
      else if (r.resolution === "reject_match" && r.doLineKey) rejected.add(tripleKey(r.appointmentId, r.treatmentCode || "", r.doLineKey));
      else itemRes.set(key, r);
    } else if (r.target === "do_line" && r.doLineKey) {
      lineRes.set(r.doLineKey, r);
    }
  }

  // Insertion order matters below (it decides which duplicate is named first), as in the bot.
  const results = new Map<number, ItemResult>();
  const matchable: RItem[] = [];

  for (const it of items) {
    const a = it.appt;
    if (NOT_PERFORMED_STATUSES.has(a.status)) {
      results.set(it.id, newResult(it, NOT_PERFORMED, { reason: `Appointment ${a.status.replaceAll("_", "-")}` }));
      continue;
    }
    const t = it.code ? catalog.get(it.code) : undefined;
    if (!t) {
      results.set(it.id, newResult(it, UNKNOWN_TREATMENT, { reason: `'${it.raw}' is not in the treatment catalog` }));
      continue;
    }
    if (!t.requiresDo) {
      // Assumption (unconfirmed): consultations need no DO.
      results.set(it.id, newResult(it, NO_DO_REQUIRED, { reason: `${t.category || "Treatment"} - no DO expected` }));
      continue;
    }
    if (t.productCodes.length === 0) {
      const oos = a.tags.filter((tag) => settings.outOfScopeTags.includes(tag));
      if (oos.length > 0) results.set(it.id, newResult(it, OUT_OF_SCOPE, { reason: `Tagged ${oos.join(", ")}` }));
      else results.set(it.id, newResult(it, NO_PRODUCT_MAP, { reason: `No product code mapped to ${t.name}` }));
      continue;
    }
    matchable.push(it);
  }

  const assigned = new Set<number>();
  const record = (it: RItem, status: ItemStatus, ln: RLine, lag: number | null, score: number | null, reason = "") => {
    assigned.add(it.id);
    results.set(it.id, newResult(it, status, { line: ln, lagDays: lag, score, reason }));
  };

  // Pass 0: manual matches
  for (const it of matchable) {
    for (const [apptId, code, lineKey] of manualPairs) {
      if (apptId === it.appt.id && code === (it.code || "") && !assigned.has(it.id)) {
        const ln = lineByKey.get(lineKey);
        if (ln && ln.remainingDelivered > 0) {
          ln.remainingDelivered -= 1;
          record(it, MATCHED_MANUAL, ln, diffDays(ln.trxnDate, it.appt.apptDate), null, "Confirmed by CS");
        }
      }
    }
  }

  interface Candidate {
    key: SortKey;
    it: RItem;
    ln: RLine;
    lag: number;
    score: number;
  }

  const candidates = (
    it: RItem,
    products: readonly string[],
    minScore: number,
    ignoreName: boolean,
    allowedDocs: Set<string> | null,
    usePending: boolean,
    /** Only lines of these DO numbers. The number is the link, so the date window is not applied. */
    doNos: Set<string> | null = null,
  ): Candidate[] => {
    const out: Candidate[] = [];
    const primary = new Set(catalog.productsFor(it.code));
    for (const pc of products) {
      for (const ln of linesByProduct.get(pc) ?? []) {
        if (allowedDocs !== null && !allowedDocs.has(ln.docNo)) continue;
        if (doNos !== null && !(ln.doNo && doNos.has(ln.doNo))) continue;
        const cap = usePending ? ln.remainingPending : ln.remainingDelivered;
        if (cap <= 0) continue;
        if (rejected.has(tripleKey(it.appt.id, it.code || "", ln.lineKey))) continue;
        const lag = diffDays(ln.trxnDate, it.appt.apptDate);
        const isPkg = ln.delivered + ln.pending >= 2;
        if (doNos === null) {
          // The DO / bill may be keyed up to N days after the treatment...
          if (lag > settings.matchLateDays) continue;
          // ...or before it: a package (2+ units on the line) is bought up to a year ahead, a single bill up to 2 weeks.
          const early = isPkg ? settings.matchEarlyDaysPackage : settings.matchEarlyDaysSingle;
          if (lag < -early) continue;
        }
        let score: number;
        if (ignoreName) {
          score = 100;
        } else {
          score = nameScore(it.appt.keys, ln.keys);
          if (it.appt.memberCode && it.appt.memberCode === ln.memberCode) score = Math.max(score, 92);
        }
        if (score < minScore) continue;
        const penalty = lag >= 0 ? lag * 3 : Math.abs(lag) * (isPkg ? 1 : 4);
        const key: SortKey = [score, -penalty, ln.productCode !== null && primary.has(ln.productCode) ? 1 : 0, -it.id, ln.lineKey];
        out.push({ key, it, ln, lag, score });
      }
    }
    return out;
  };

  const runPass = (
    productsFn: (it: RItem) => readonly string[],
    minScore: number,
    status: ItemStatus,
    opts: {
      ignoreName?: boolean;
      allowedFn?: (it: RItem) => Set<string> | null;
      usePending?: boolean;
      /** The DO numbers an item may be matched to; an item with none is left for the later passes. */
      doNoFn?: (it: RItem) => Set<string> | null;
    } = {},
  ) => {
    const ignoreName = opts.ignoreName ?? false;
    const usePending = opts.usePending ?? false;
    const pairs: Candidate[] = [];
    for (const it of matchable) {
      if (assigned.has(it.id)) continue;
      let allowed: Set<string> | null = null;
      if (opts.allowedFn) {
        allowed = opts.allowedFn(it);
        if (!allowed) continue;
      }
      let doNos: Set<string> | null = null;
      if (opts.doNoFn) {
        doNos = opts.doNoFn(it);
        if (!doNos) continue;
      }
      pairs.push(...candidates(it, productsFn(it), minScore, ignoreName, allowed, usePending, doNos));
    }
    // Best pairs first: name score, then date closeness, then primary product.
    pairs.sort((x, y) => cmpKeyDesc(x.key, y.key));
    for (const { it, ln, lag, score } of pairs) {
      if (assigned.has(it.id)) continue;
      if (usePending) {
        if (ln.remainingPending <= 0) continue;
        ln.remainingPending -= 1;
      } else {
        if (ln.remainingDelivered <= 0) continue;
        ln.remainingDelivered -= 1;
      }
      record(it, status, ln, lag, score);
    }
  };

  const primaryFn = (it: RItem) => catalog.productsFor(it.code);
  const relatedFn = (it: RItem) => catalog.relatedFor(it.code);

  // Pass 0b: the DO number written on the appointment. Only the per-DO export has DO numbers: with a
  // listing that has none, nothing here runs and the result is the bot's.
  const listedDoNos = new Set<string>();
  for (const ln of lines) if (ln.doNo) listedDoNos.add(ln.doNo);
  const doNosOf = (it: RItem): Set<string> | null => {
    const own = it.appt.docRefs.map((ref) => ref.toUpperCase()).filter((ref) => listedDoNos.has(ref));
    return own.length > 0 ? new Set(own) : null;
  };
  if (listedDoNos.size > 0) runPass(primaryFn, 0, MATCHED_DO, { ignoreName: true, doNoFn: doNosOf });

  // Pass 1: strict
  runPass(primaryFn, settings.nameStrict, MATCHED);

  // Pass 2: shared DO reference
  const linked: ItemStatus[] = [MATCHED, MATCHED_MANUAL, MATCHED_FUZZY, MATCHED_REF];
  const refDocsMap = (): Map<string, Set<string>> => {
    const m = new Map<string, Set<string>>();
    for (const res of results.values()) {
      if (res.line === null || !linked.includes(res.status)) continue;
      for (const ref of res.item.appt.docRefs) {
        if (!isHomeRef(ref, settings.homeDocPrefixes)) continue;
        const docs = m.get(ref);
        if (docs) docs.add(res.line.docNo);
        else m.set(ref, new Set([res.line.docNo]));
      }
    }
    return m;
  };
  let refMap = refDocsMap();
  const allowedByRef = (it: RItem): Set<string> | null => {
    const docs = new Set<string>();
    for (const ref of it.appt.docRefs) for (const doc of refMap.get(ref) ?? []) docs.add(doc);
    return docs.size > 0 ? docs : null;
  };
  runPass(primaryFn, 0, MATCHED_REF, { ignoreName: true, allowedFn: allowedByRef });
  // Pass 3: fuzzy names
  runPass(primaryFn, settings.nameFuzzy, MATCHED_FUZZY);
  // Shared refs again (fuzzy matches can unlock group members)
  refMap = refDocsMap();
  runPass(primaryFn, 0, MATCHED_REF, { ignoreName: true, allowedFn: allowedByRef });
  // Pass 4: related products (first on the appointment's own DO number, then by name)
  if (listedDoNos.size > 0) runPass(relatedFn, 0, MATCHED_SUBST, { ignoreName: true, doNoFn: doNosOf });
  runPass(relatedFn, settings.nameFuzzy, MATCHED_SUBST);
  // Pass 5: billed but not delivered
  runPass(primaryFn, settings.nameFuzzy, PENDING_DO, { usePending: true });

  for (const res of results.values()) {
    if (res.line === null) continue;
    if (res.status === MATCHED_SUBST) {
      res.reason = `Booked ${catalog.name(res.item.code)}, DO has ${res.line.productName}`;
    } else if (res.status === MATCHED_DO) {
      // The number settles it; say so when the DO is under another name (family billed under one person).
      const a = res.item.appt;
      const sameMember = a.memberCode !== "" && a.memberCode === res.line.memberCode;
      res.score = nameScore(a.keys, res.line.keys);
      if (res.score < settings.nameStrict && !sameMember) {
        res.reason = `DO no. ${res.line.doNo} matches; name on DO: ${res.line.customerName}`;
      }
    } else if (res.status === MATCHED_FUZZY) {
      res.reason = `Name on DO: ${res.line.customerName}`;
    } else if (res.status === MATCHED_REF) {
      res.reason = `Billed under ${res.line.customerName} (same DO no. on appointment)`;
    } else if (res.status === PENDING_DO) {
      res.reason =
        `${res.line.docNo} has ${res.line.productName} with qty delivered ` +
        `${res.line.delivered} / left ${res.line.pending} (${res.line.deliveryStatus || "n/a"})`;
      const due = notDueYet(res.item.appt.apptDate, coverage, settings);
      res.dueDate = due || doDueDate(settings, res.item.appt.apptDate);
      if (due !== null) {
        res.status = AWAITING_DO;
        res.reason = `Billed (${res.line.docNo}), DO not issued yet - CS has until ${strftime(due, "%a %d %b")}`;
      }
    }
  }

  // Unmatched classification
  for (const it of matchable) {
    if (assigned.has(it.id)) continue;
    const a = it.appt;
    const key = `${a.id}|${it.code || ""}`;
    const decided = itemRes.get(key);
    if (decided) {
      results.set(it.id, newResult(it, RESOLVED, { resolution: decided, reason: resolutionLabel(decided.resolution, decided.resolution) }));
      continue;
    }
    if (!coverageCovers(coverage, a.apptDate)) {
      results.set(it.id, newResult(it, NOT_COVERED, { reason: "Appointment date is outside the uploaded DO listing dates" }));
      continue;
    }
    // Assumption (unconfirmed): MJO-tagged customers are billed in another system.
    const oos = a.tags.filter((tag) => settings.outOfScopeTags.includes(tag));
    if (oos.length > 0) {
      results.set(it.id, newResult(it, OUT_OF_SCOPE, { reason: `Tagged ${oos.join(", ")} - DO issued in another system` }));
      continue;
    }
    // Refs from other outlets (MJM-HQ, HSC-OC ...) are verified in that outlet's DO listing, not this one.
    const homeRefs = a.docRefs.filter((r) => isHomeRef(r, settings.homeDocPrefixes));
    const otherRefs = a.docRefs.filter((r) => !isHomeRef(r, settings.homeDocPrefixes));
    if (otherRefs.length > 0 && homeRefs.length === 0) {
      results.set(it.id, newResult(it, OTHER_OUTLET, { reason: `Ref ${otherRefs.join(", ")}` }));
      continue;
    }
    const kw = outletKeyword(a, settings);
    if (kw && homeRefs.length === 0) {
      results.set(it.id, newResult(it, OTHER_OUTLET, { reason: `Package under '${kw}'` }));
      continue;
    }
    const due = notDueYet(a.apptDate, coverage, settings);
    if (due !== null) {
      results.set(
        it.id,
        newResult(it, AWAITING_DO, {
          dueDate: due,
          reason: `No DO yet - CS has until ${strftime(due, "%a %d %b")} (${settings.doGraceDays} working days)`,
        }),
      );
      continue;
    }
    if (a.tags.includes("STAFF")) {
      results.set(it.id, newResult(it, STAFF_NO_DO, { reason: "Staff treatment with no DO" }));
      continue;
    }
    if (a.tags.includes("FOC")) {
      results.set(it.id, newResult(it, FOC_NO_DO, { reason: "FOC treatment with no DO (FOC qty)" }));
      continue;
    }
    const res = newResult(it, MISSING_DO, { dueDate: doDueDate(settings, a.apptDate) });
    if (homeRefs.length > 0) res.reason = `DO no. noted on appointment: ${homeRefs.join(", ")}`;
    results.set(it.id, res);
  }

  // Resolutions also override non-matched informational statuses (except NOT_PERFORMED).
  const overridable: ItemStatus[] = [NO_PRODUCT_MAP, UNKNOWN_TREATMENT, NO_DO_REQUIRED, STAFF_NO_DO, FOC_NO_DO, OTHER_OUTLET, OUT_OF_SCOPE, NOT_COVERED];
  for (const it of items) {
    const res = results.get(it.id);
    if (!res || res.line !== null || res.status === RESOLVED || res.status === NOT_PERFORMED) continue;
    const decided = itemRes.get(`${it.appt.id}|${it.code || ""}`);
    if (decided && overridable.includes(res.status)) {
      results.set(it.id, newResult(it, RESOLVED, { resolution: decided, reason: resolutionLabel(decided.resolution, decided.resolution) }));
    }
  }

  // Duplicate / rescheduled entries (same customer key exactly, same treatment, within N days)
  const good: ItemStatus[] = [MATCHED, MATCHED_DO, MATCHED_REF, MATCHED_FUZZY, MATCHED_SUBST, MATCHED_MANUAL, PENDING_DO];
  const byCode = new Map<string, ItemResult[]>();
  for (const r of results.values()) {
    if (!r.item.code) continue;
    const list = byCode.get(r.item.code);
    if (list) list.push(r);
    else byCode.set(r.item.code, [r]);
  }
  for (const r of Array.from(results.values())) {
    if (r.status !== MISSING_DO) continue;
    const a = r.item.appt;
    for (const other of byCode.get(r.item.code ?? "") ?? []) {
      const oa = other.item.appt;
      if (oa.id === a.id || !a.keys.some((k) => oa.keys.includes(k))) continue;
      const gap = Math.abs(diffDays(oa.apptDate, a.apptDate));
      if (gap > settings.duplicateWindowDays) continue;
      const sameDayDup = gap === 0 && oa.id < a.id && other.status !== NOT_PERFORMED;
      if (good.includes(other.status) || sameDayDup) {
        r.status = POSSIBLE_DUP;
        const where = other.line ? ` (matched to ${other.line.docNo})` : "";
        r.reason = `Same customer & treatment on ${strftime(oa.apptDate, "%d %b")} (#${oa.id})${where}`;
        break;
      }
    }
  }

  // Context for remaining misses: same customer flagged MJO / other outlet on a nearby visit.
  const apptsById = new Map<number, RAppt>();
  for (const it of items) apptsById.set(it.appt.id, it.appt);
  const byKey = new Map<string, RAppt[]>();
  for (const a of apptsById.values()) {
    for (const k of a.keys) {
      const list = byKey.get(k);
      if (list) list.push(a);
      else byKey.set(k, [a]);
    }
  }
  for (const r of results.values()) {
    if (r.status !== MISSING_DO) continue;
    const a = r.item.appt;
    const notes: string[] = [];
    for (const k of a.keys) {
      for (const oa of byKey.get(k) ?? []) {
        if (oa.id === a.id || Math.abs(diffDays(oa.apptDate, a.apptDate)) > 31) continue;
        const oos = oa.tags.filter((t) => settings.outOfScopeTags.includes(t));
        if (oos.length > 0) notes.push(`same customer tagged ${oos[0]} on ${strftime(oa.apptDate, "%d %b")}`);
        const kw = outletKeyword(oa, settings);
        const otherRefs = oa.docRefs.filter((x) => !isHomeRef(x, settings.homeDocPrefixes));
        if (kw || otherRefs.length > 0) {
          notes.push(`same customer's package under ${kw || otherRefs[0]} on ${strftime(oa.apptDate, "%d %b")}`);
        }
      }
    }
    if (notes.length > 0) {
      const top = uniq(notes).slice(0, 2);
      r.reason = (r.reason ? r.reason + "; " : "") + top.join("; ");
    }
  }

  // Possible matches: the only unmatched DO for that product within 1 day before / 3 days after,
  // and that DO line is the only candidate for this one missing item (one-to-one).
  const missing = Array.from(results.values()).filter((r) => r.status === MISSING_DO);
  const candMap = new Map<number, RLine[]>();
  const lineToItems = new Map<string, Set<number>>();
  for (const r of missing) {
    const cands: RLine[] = [];
    // The booking names its own DO / bill: a line of another DO is not a possible match for it. Only a
    // line with a DO number can be told apart this way, so the bill-line listing is left as the bot has it.
    const ownRefs = new Set(
      r.item.appt.docRefs.filter((ref) => isHomeRef(ref, settings.homeDocPrefixes)).map((ref) => ref.toUpperCase()),
    );
    for (const pc of catalog.productsFor(r.item.code)) {
      for (const ln of linesByProduct.get(pc) ?? []) {
        if (ln.remainingDelivered <= 0) continue; // only delivered-but-unlinked units are evidence of a treatment
        if (ln.doNo && ownRefs.size > 0 && !ownRefs.has(ln.doNo.toUpperCase()) && !ownRefs.has(ln.docNo.toUpperCase())) continue;
        const lag = diffDays(ln.trxnDate, r.item.appt.apptDate);
        if (lag >= -1 && lag <= 3) cands.push(ln);
      }
    }
    candMap.set(r.item.id, cands);
    for (const ln of cands) {
      const set = lineToItems.get(ln.lineKey);
      if (set) set.add(r.item.id);
      else lineToItems.set(ln.lineKey, new Set([r.item.id]));
    }
  }
  for (const r of missing) {
    const cands = candMap.get(r.item.id) ?? [];
    if (cands.length !== 1) continue;
    const ln = cands[0];
    const users = lineToItems.get(ln.lineKey);
    if (!users || users.size !== 1 || !users.has(r.item.id)) continue;
    r.status = SUGGESTED;
    r.suggestion = { lineKey: ln.lineKey, source: "rule" };
    r.line = ln;
    r.lagDays = diffDays(ln.trxnDate, r.item.appt.apptDate);
    r.score = nameScore(r.item.appt.keys, ln.keys);
    r.reason =
      `Only unmatched ${ln.productName} DO near this date: ${ln.docNo} ` +
      `${ln.customerName} (${strftime(ln.trxnDate, "%d-%m")}) - same customer?`;
  }

  // Hints: nearby DO lines for the same customer
  const hinted: ItemStatus[] = [MISSING_DO, AWAITING_DO, SUGGESTED, POSSIBLE_DUP, PENDING_DO, MATCHED_SUBST, NO_PRODUCT_MAP, NO_DO_REQUIRED, STAFF_NO_DO, FOC_NO_DO, OTHER_OUTLET];
  for (const r of results.values()) {
    if (!hinted.includes(r.status)) continue;
    const a = r.item.appt;
    const near: RLine[] = [];
    for (const ln of lines) {
      const gap = diffDays(ln.trxnDate, a.apptDate);
      if (gap >= -7 && gap <= settings.matchLateDays && nameScore(a.keys, ln.keys) >= settings.nameFuzzy) near.push(ln);
    }
    near.sort(
      (x, y) =>
        Math.abs(diffDays(x.trxnDate, a.apptDate)) - Math.abs(diffDays(y.trxnDate, a.apptDate)) || cmpStr(x.docNo, y.docNo),
    );
    for (const ln of near.slice(0, 4)) {
      const qty = ln.delivered + ln.pending;
      const prod = ln.productCode ? `${ln.productCode} ${ln.productName}` : "(no product lines)";
      r.hints.push(`${ln.docNo} ${strftime(ln.trxnDate, "%d-%m")} ${prod} x${qty} [${ln.deliveryStatus || "-"}]`);
    }
  }

  const reported = Array.from(results.values()).filter((r) => start <= r.item.appt.apptDate && r.item.appt.apptDate <= end);
  reported.sort(
    (x, y) =>
      cmpStr(x.item.appt.apptDate, y.item.appt.apptDate) ||
      cmpStr(x.item.appt.timeStart || "99", y.item.appt.timeStart || "99") ||
      x.item.appt.id - y.item.appt.id ||
      x.item.id - y.item.id,
  );

  const suggestedFor = new Map<string, ItemResult>();
  for (const r of results.values()) {
    if (r.status === SUGGESTED && r.suggestion) suggestedFor.set(r.suggestion.lineKey, r);
  }
  const lineResults: LineResult[] = [];
  for (const ln of lines) {
    if (!(start <= ln.trxnDate && ln.trxnDate <= end)) continue;
    const kind = productKind(ln.productCode, catalog, settings);
    const lres = lineRes.get(ln.lineKey) ?? null;
    if (kind === "none") {
      lineResults.push({ line: ln, status: NO_PRODUCT_DOC, units: 0, kind, reason: "Document has no product lines", resolution: null });
      continue;
    }
    if (ln.remainingDelivered > 0) {
      if (lres) {
        lineResults.push({
          line: ln, status: LINE_RESOLVED, units: ln.remainingDelivered, kind,
          reason: resolutionLabel(lres.resolution, ""), resolution: lres,
        });
      } else if (kind === "treatment") {
        const sug = suggestedFor.get(ln.lineKey);
        let reason = "Delivered treatment not linked to any appointment";
        if (sug) {
          const sa = sug.item.appt;
          reason = `Possible match: ${sa.customerName} on ${strftime(sa.apptDate, "%d %b")} (#${sa.id})`;
        }
        lineResults.push({ line: ln, status: DO_NO_APPT, units: ln.remainingDelivered, kind, reason, resolution: null });
      } else {
        lineResults.push({ line: ln, status: RETAIL, units: ln.remainingDelivered, kind, reason: "Retail item", resolution: null });
      }
    }
    if (ln.remainingPending > 0 && kind === "treatment") {
      lineResults.push({ line: ln, status: PACKAGE_BALANCE, units: ln.remainingPending, kind, reason: "Undelivered balance", resolution: null });
    }
  }

  const apptsIn = new Map<number, RAppt>();
  for (const r of reported) apptsIn.set(r.item.appt.id, r.item.appt);
  const appts = Array.from(apptsIn.values()).sort(
    (x, y) => cmpStr(x.apptDate, y.apptDate) || cmpStr(x.timeStart || "", y.timeStart || ""),
  );

  return {
    start,
    end,
    generatedAt: now,
    items: reported,
    lines: lineResults,
    appts,
    coverage,
    aiUsed: false,
    graceDays: settings.doGraceDays,
  };
}

// ----------------------------------------------------------------------------- views over a result

/** Count of every item and line status, in first-seen order. */
export function counts(res: ReconResult): Record<string, number> {
  const c: Record<string, number> = {};
  for (const r of res.items) c[r.status] = (c[r.status] ?? 0) + 1;
  for (const lr of res.lines) c[lr.status] = (c[lr.status] ?? 0) + 1;
  return c;
}

export function byStatus(res: ReconResult): Map<ItemStatus, ItemResult[]> {
  const out = new Map<ItemStatus, ItemResult[]>();
  for (const r of res.items) {
    const list = out.get(r.status);
    if (list) list.push(r);
    else out.set(r.status, [r]);
  }
  return out;
}

export function groupItems(res: ReconResult, group: StatusGroup): ItemResult[] {
  return res.items.filter((r) => statusGroup(r.status) === group);
}

function byDateTimeName(x: ItemResult, y: ItemResult): number {
  return (
    cmpStr(x.item.appt.apptDate, y.item.appt.apptDate) ||
    cmpStr(x.item.appt.timeStart || "", y.item.appt.timeStart || "") ||
    cmpStr(x.item.appt.customerName, y.item.appt.customerName)
  );
}

/** Missing or not-issued DOs: treatments done with money at risk. */
export function actionItems(res: ReconResult): ItemResult[] {
  return groupItems(res, "action").sort(byDateTimeName);
}

export function waitingItems(res: ReconResult): ItemResult[] {
  return groupItems(res, "wait").sort(byDateTimeName);
}

export function reviewItems(res: ReconResult): ItemResult[] {
  return groupItems(res, "review").sort(
    (x, y) => cmpStr(x.item.appt.apptDate, y.item.appt.apptDate) || cmpStr(x.item.appt.customerName, y.item.appt.customerName),
  );
}

export function reviewLines(res: ReconResult): LineResult[] {
  return res.lines
    .filter((lr) => statusGroup(lr.status) === "review")
    .sort((x, y) => cmpStr(x.line.trxnDate, y.line.trxnDate) || cmpStr(x.line.docNo, y.line.docNo));
}

export interface GroupCounts {
  items: number;
  ok: number;
  action: number;
  wait: number;
  review: number;
  na: number;
}

export interface DoctorBreakdown extends GroupCounts {
  doctor: string;
  /** Appointments that took place (not cancelled / postponed / no-show). */
  appointments: number;
}

/** Items per attending doctor, in the configured doctor order (pass the settings when the doctor list is customised). */
export function byDoctor(res: ReconResult, settings: Pick<EngineSettings, "doctors"> = DEFAULT_SETTINGS): DoctorBreakdown[] {
  const rows = new Map<string, DoctorBreakdown>();
  const apptsSeen = new Map<string, Set<number>>();
  for (const r of res.items) {
    const doc = r.item.appt.doctor || "(none)";
    let row = rows.get(doc);
    if (!row) {
      row = { doctor: doc, appointments: 0, items: 0, ok: 0, action: 0, wait: 0, review: 0, na: 0 };
      rows.set(doc, row);
      apptsSeen.set(doc, new Set());
    }
    if (!NOT_PERFORMED_STATUSES.has(r.item.appt.status)) (apptsSeen.get(doc) as Set<number>).add(r.item.appt.id);
    row.items += 1;
    row[statusGroup(r.status)] += 1;
  }
  for (const [doc, row] of rows) row.appointments = (apptsSeen.get(doc) as Set<number>).size;
  const order = (doc: string) => {
    const i = settings.doctors.indexOf(doc);
    return i >= 0 ? i : Number.MAX_SAFE_INTEGER;
  };
  return Array.from(rows.values()).sort((x, y) => order(x.doctor) - order(y.doctor) || cmpStr(x.doctor, y.doctor));
}

export interface TreatmentBreakdown extends GroupCounts {
  code: string;
  name: string;
}

/** Items per treatment, most frequent first. */
export function byTreatment(res: ReconResult, catalog: Catalog): TreatmentBreakdown[] {
  const rows = new Map<string, TreatmentBreakdown>();
  for (const r of res.items) {
    const code = r.item.code || "?";
    let row = rows.get(code);
    if (!row) {
      const name = r.item.code ? catalog.name(r.item.code) : `UNRECOGNISED: ${r.item.raw}`;
      row = { code, name, items: 0, ok: 0, action: 0, wait: 0, review: 0, na: 0 };
      rows.set(code, row);
    }
    row.items += 1;
    row[statusGroup(r.status)] += 1;
  }
  return Array.from(rows.values()).sort((x, y) => y.items - x.items || cmpStr(x.name, y.name));
}

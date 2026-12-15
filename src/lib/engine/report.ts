/**
 * Recon output as data: one flat row per appointment treatment / DO line, and the summary counts.
 *
 * The row format is the one the business asked for: plain, row by row, appointment on the left and the DO
 * listing line on the right, with a Result and a Remark. No dashboards.
 */
import type { Catalog } from "./catalog";
import { strftime, type IsoDate } from "./dates";
import { cmpStr } from "./pyre";
import {
  AWAITING_DO,
  counts,
  DO_NO_APPT,
  FOC_NO_DO,
  itemSession,
  MATCHED,
  MATCHED_DO,
  MATCHED_FUZZY,
  MATCHED_MANUAL,
  MATCHED_REF,
  MATCHED_SUBST,
  MISSING_DO,
  NO_DO_REQUIRED,
  NO_PRODUCT_MAP,
  NOT_COVERED,
  NOT_PERFORMED,
  OTHER_OUTLET,
  OUT_OF_SCOPE,
  PENDING_DO,
  POSSIBLE_DUP,
  RESOLVED,
  STAFF_NO_DO,
  STATUS_INFO,
  SUGGESTED,
  UNKNOWN_TREATMENT,
  type ItemResult,
  type ItemStatus,
  type ReconResult,
  type RLine,
  type StatusInfo,
} from "./recon";

/** Treatment done, nothing in the DO listing for that customer and treatment. */
export const NO_DO = "NO DO";
/** Something was found but it differs (name, product, bill without DO, DO no. the listing cannot confirm). */
export const NOT_TALLY = "NOT TALLY";
/** A delivered treatment in the listing with no appointment. */
export const DO_ONLY = "DO, NO APPOINTMENT";
export const TALLY = "OK";
/** MJO, other outlet, consultation, cancelled, no product code ... with the reason in the remark. */
export const NOT_CHECKED = "NOT CHECKED";

export type FlatResult = typeof NO_DO | typeof NOT_TALLY | typeof DO_ONLY | typeof TALLY | typeof NOT_CHECKED;

/** The results that need someone to look (the "To check" sheet). */
export const PROBLEMS: readonly FlatResult[] = [NO_DO, NOT_TALLY, DO_ONLY];

/** Display order of results within a day and customer. */
export const RESULT_ORDER: Record<FlatResult, number> = {
  [NO_DO]: 0,
  [NOT_TALLY]: 1,
  [DO_ONLY]: 2,
  [TALLY]: 3,
  [NOT_CHECKED]: 4,
};

/** One line of the recon: an appointment treatment, a DO line, or the two side by side. */
export interface FlatRow {
  result: FlatResult;
  remark: string;
  /** The appointment date, or the DO date for a DO-only row. */
  day: IsoDate;
  item: ItemResult | null;
  line: RLine | null;
}

function info(status: string): StatusInfo | undefined {
  return (STATUS_INFO as Record<string, StatusInfo | undefined>)[status];
}

/** "✅ DO found" */
export function statusLabel(status: string): string {
  const i = info(status);
  return `${i?.emoji ?? ""} ${i?.label ?? status}`.trim();
}

/** "Tue 27 Oct 2026" or "01 Oct – 31 Oct 2026" */
export function periodLabel(res: Pick<ReconResult, "start" | "end">): string {
  if (res.start === res.end) return strftime(res.start, "%a %d %b %Y");
  return `${strftime(res.start, "%d %b")} – ${strftime(res.end, "%d %b %Y")}`;
}

/** The DO listing date ranges on file, e.g. "01 Oct–31 Oct 2026" (last three). */
export function coverageLabel(res: Pick<ReconResult, "coverage">): string {
  const cov = res.coverage;
  if (cov.intervals.length === 0) return "no DO listing uploaded yet";
  return cov.intervals
    .slice(-3)
    .map(([a, b]) => `${strftime(a, "%d %b")}–${strftime(b, "%d %b %Y")}`)
    .join(", ");
}

/** "NAD+ (3/6)" - the standard treatment name with its session note. */
export function treatmentLabel(r: ItemResult, catalog: Catalog): string {
  const name = r.item.code ? catalog.name(r.item.code) : `? ${r.item.raw}`;
  const session = itemSession(r.item);
  return session ? `${name} (${session})` : name;
}

/** Engine status -> the plain result and remark the business reads. */
export function classifyItem(r: ItemResult, catalog: Catalog): [FlatResult, string] {
  const a = r.item.appt;
  const ln = r.line;
  const st: ItemStatus = r.status;
  if (st === MATCHED) return [TALLY, ""];
  if (st === MATCHED_MANUAL) return [TALLY, "Matched manually by CS"];
  // The DO number on the appointment is in the listing; the remark only speaks when the DO is under another name.
  if (st === MATCHED_DO) return [TALLY, r.reason];
  if (st === MATCHED_REF) return [TALLY, r.reason];
  if (st === MATCHED_FUZZY && ln !== null) {
    return [NOT_TALLY, `Name differs: appointment '${a.customerName}', DO listing '${ln.customerName}'`];
  }
  if (st === MATCHED_SUBST && ln !== null) {
    return [NOT_TALLY, `Product differs: appointment ${catalog.name(r.item.code)}, DO listing ${ln.productName}`];
  }
  if (st === SUGGESTED) {
    return [NOT_TALLY, "Possible match only: same product near this date under another name - please check"];
  }
  if (st === PENDING_DO && ln !== null) {
    return [NOT_TALLY, `Bill found but DO not issued: qty delivered ${ln.delivered}, qty left ${ln.pending}`];
  }
  if (st === MISSING_DO) {
    // CS writes the DO no. on the appointment after issuing it. The bill-line listing shows bill numbers
    // (RN / CB) only, and the per-DO listing covers some dates only, so a DO no. on the appointment with
    // nothing matching is "cannot confirm", not "no DO".
    if (a.docRefs.length > 0) return [NOT_TALLY, "Appointment has a DO no. but nothing matching in this DO listing"];
    return [NO_DO, r.reason];
  }
  if (st === POSSIBLE_DUP) return [NO_DO, `Possible double entry: ${r.reason}`];
  if (st === STAFF_NO_DO) return [NO_DO, "Staff treatment"];
  if (st === FOC_NO_DO) return [NO_DO, "FOC treatment"];
  const label = info(st)?.label ?? st;
  return [NOT_CHECKED, r.reason && r.reason !== label ? `${label}: ${r.reason}` : label];
}

/** Every appointment treatment and every unlinked treatment DO line as one flat, date-ordered list. */
export function flatRows(res: ReconResult, catalog: Catalog): FlatRow[] {
  const rows: FlatRow[] = [];
  const shownLines = new Set<string>();
  for (const r of res.items) {
    const [result, remark] = classifyItem(r, catalog);
    rows.push({ result, remark, day: r.item.appt.apptDate, item: r, line: r.line });
    if (r.status === SUGGESTED && r.line !== null) shownLines.add(r.line.lineKey);
  }
  for (const lr of res.lines) {
    if (lr.status !== DO_NO_APPT) continue;
    const ln = lr.line;
    if (shownLines.has(ln.lineKey) && lr.units <= 1) continue; // already shown next to the appointment it may belong to
    const remark = lr.units === ln.delivered ? "" : `${lr.units} of ${ln.delivered} delivered units have no appointment`;
    rows.push({ result: DO_ONLY, remark, day: ln.trxnDate, item: null, line: ln });
  }
  const nameOf = (x: FlatRow) => (x.item ? x.item.item.appt.customerName : (x.line as RLine).customerName).toLowerCase();
  rows.sort((x, y) => cmpStr(x.day, y.day) || cmpStr(nameOf(x), nameOf(y)) || RESULT_ORDER[x.result] - RESULT_ORDER[y.result]);
  return rows;
}

/** Why rows were not checked, in the order the summary lists them. */
const NOT_CHECKED_BREAKDOWN: Array<[ItemStatus, string]> = [
  [OUT_OF_SCOPE, "MJO"],
  [OTHER_OUTLET, "other outlet"],
  [NO_PRODUCT_MAP, "no product code"],
  [NO_DO_REQUIRED, "consultation"],
  [NOT_PERFORMED, "cancelled/postponed"],
  [NOT_COVERED, "outside DO listing dates"],
  [UNKNOWN_TREATMENT, "treatment not recognised"],
  [AWAITING_DO, "awaiting DO"],
  [RESOLVED, "resolved"],
];

export interface ReconSummary {
  period: string;
  coverage: string;
  /** False until a DO listing has been uploaded. */
  hasCoverage: boolean;
  noDo: number;
  notTally: number;
  doOnly: number;
  tally: number;
  notChecked: number;
  /** Rows on the "To check" sheet. */
  toCheck: number;
  /** Item counts behind "not checked" (by engine status), only those above zero. */
  notCheckedBreakdown: Array<{ status: ItemStatus; label: string; count: number }>;
  /** The NO DO rows, in display order. */
  noDoRows: FlatRow[];
}

/** The numbers the recon summary shows. Pass `rows` when `flatRows` was already computed. */
export function summarize(res: ReconResult, catalog: Catalog, rows: FlatRow[] = flatRows(res, catalog)): ReconSummary {
  const n: Record<FlatResult, number> = { [NO_DO]: 0, [NOT_TALLY]: 0, [DO_ONLY]: 0, [TALLY]: 0, [NOT_CHECKED]: 0 };
  for (const x of rows) n[x.result] += 1;
  const c = counts(res);
  return {
    period: periodLabel(res),
    coverage: coverageLabel(res),
    hasCoverage: res.coverage.intervals.length > 0,
    noDo: n[NO_DO],
    notTally: n[NOT_TALLY],
    doOnly: n[DO_ONLY],
    tally: n[TALLY],
    notChecked: n[NOT_CHECKED],
    toCheck: n[NO_DO] + n[NOT_TALLY] + n[DO_ONLY],
    notCheckedBreakdown: NOT_CHECKED_BREAKDOWN.filter(([st]) => c[st]).map(([status, label]) => ({ status, label, count: c[status] })),
    noDoRows: rows.filter((x) => x.result === NO_DO),
  };
}

import type { IsoDate } from "@/lib/dates";

/** The plain results the business reads (same words as the Excel report). */
export const RESULT = {
  NO_DO: "NO DO",
  NOT_TALLY: "NOT TALLY",
  DO_ONLY: "DO, NO APPOINTMENT",
  TALLY: "OK",
  NOT_CHECKED: "NOT CHECKED",
} as const;

export type ReconResultKind = (typeof RESULT)[keyof typeof RESULT];

export const PROBLEM_RESULTS: readonly ReconResultKind[] = [RESULT.NO_DO, RESULT.NOT_TALLY, RESULT.DO_ONLY];

export type ReconApptSide = {
  id: number;
  date: IsoDate;
  time: string | null;
  customer: string;
  doctor: string;
  /** Standard treatment name with session, e.g. "NAD+ (3/6)". */
  treatment: string;
  code: string | null;
  docRefs: string[];
  tags: string[];
  status: string;
};

export type ReconLineSide = {
  lineKey: string;
  /** The DO itself. Empty for a listing without DO numbers (the bill-line export). */
  doNo: string;
  /** The bill (RN / CB): "Document No." in the bill-line export, "Ref No" in the per-DO one. */
  docNo: string;
  memberCode: string;
  name: string;
  trxnDate: IsoDate;
  productCode: string;
  productName: string;
  delivered: number;
  pending: number;
  deliveryStatus: string;
};

export type ReconResolution = {
  kind: string;
  label: string;
  note: string;
  by: string;
  at: string;
};

/** One line of the recon: an appointment treatment, a DO listing line, or the two side by side. */
export type ReconRow = {
  key: string;
  result: ReconResultKind;
  remark: string;
  /** Engine status behind the result (decides which decisions are offered). */
  status: string;
  statusLabel: string;
  day: IsoDate;
  appt: ReconApptSide | null;
  line: ReconLineSide | null;
  /** Nearby DO lines for the same customer: context for the person deciding. */
  hints: string[];
  resolution: ReconResolution | null;
  /** The DO line shown is a candidate to confirm, not a certain match. */
  candidate: boolean;
};

export type UploadInfo = {
  id: number;
  filename: string;
  uploadedAt: string;
  by: string;
  lineCount: number;
  dateMin: IsoDate | null;
  dateMax: IsoDate | null;
};

export type ReconData = {
  from: IsoDate;
  to: IsoDate;
  /** False until a DO listing has been uploaded. */
  hasListing: boolean;
  /** DO listing date ranges on file, e.g. "01 Oct–31 Oct 2026". */
  coverage: string;
  /** True when part of the period lies outside every uploaded listing. */
  partlyUncovered: boolean;
  counts: { noDo: number; notTally: number; doOnly: number; tally: number; notChecked: number; toCheck: number };
  notCheckedBreakdown: { label: string; count: number }[];
  rows: ReconRow[];
  uploads: UploadInfo[];
  /** Tags skipped as "billed elsewhere" (e.g. MJO): shown so the assumption stays visible. */
  outOfScopeTags: string[];
};

export type MatchSuggestion = {
  /** Row key of the appointment treatment. */
  rowKey: string;
  line: ReconLineSide;
  confidence: "high" | "medium";
  reason: string;
};

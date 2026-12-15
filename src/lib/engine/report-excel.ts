/**
 * Excel output.
 *
 * The recon workbook is the format the business approved: three flat sheets with the same columns
 * ("To check", "Tally OK", "Not checked"); every row has the appointment on the left and the DO listing line
 * on the right (same column names as the listing), a Result and a Remark. Nothing else.
 */
import type ExcelJS from "exceljs";

import type { Catalog } from "./catalog";
import { dateParts, type IsoDate } from "./dates";
import type { ReconResult } from "./recon";
import { DO_ONLY, flatRows, NO_DO, NOT_CHECKED, NOT_TALLY, PROBLEMS, TALLY, treatmentLabel, type FlatResult, type FlatRow } from "./report";
import { maskId } from "./textnorm";
import { loadExcelJs } from "./xlsx";

const HEADER_FILL = "FF1F3864";
const HEADER_FONT_COLOR = "FFFFFFFF";
const GROUP_FILL = "FFD9E1F2";

/** Result cell colours (ARGB). */
export const RESULT_FILL: Record<FlatResult, string> = {
  [NO_DO]: "FFF8D7DA",
  [NOT_TALLY]: "FFFFF3CD",
  [DO_ONLY]: "FFD6EAF8",
  [TALLY]: "FFD4EDDA",
  [NOT_CHECKED]: "FFE9ECEF",
};

// Left block = the appointment, right block = the DO listing line (same column names as the listing).
// "DO No." is the DO itself (per-DO export; empty for the bill-line export) and sits first, next to the DO no.
// written on the appointment. "Document No." is the bill (RN / CB): "Ref No" in the per-DO export.
export const RECON_HEADERS = [
  "Result",
  "Appt Date", "Time", "Customer", "Doctor", "Treatment", "DO no. on appointment", "Appt #",
  "DO No.", "Document No.", "Member Code", "Name", "Trxn Date", "Product Code", "Product Name", "QTY Delivered",
  "Delivery Status",
  "Remark",
];
export const RECON_WIDTHS = [20, 11, 7, 28, 10, 24, 24, 7, 22, 22, 14, 28, 11, 12, 26, 10, 12, 70];
/** First / last column (1-based) of the appointment block and of the DO listing block. */
export const APPT_COLS: readonly [number, number] = [2, 8];
export const DO_COLS: readonly [number, number] = [9, 17];
/** The "DO No." column (1-based): the one column the bot's report does not have. */
export const DO_NO_COL = 9;
/** Columns holding dates (1-based). */
export const DATE_COLS: readonly number[] = [2, 13];

export const RECON_SHEETS = ["To check", "Tally OK", "Not checked"] as const;

export type ReconCell = string | number | null;

/** The 18 values of one recon row, in `RECON_HEADERS` order. Dates are ISO strings; empty cells are "" or null. */
export function reconRowValues(x: FlatRow, catalog: Catalog): ReconCell[] {
  let appt: ReconCell[] = [null, "", "", "", "", "", null];
  if (x.item !== null) {
    const a = x.item.item.appt;
    appt = [a.apptDate, a.timeStart || "", a.customerName, a.doctor, treatmentLabel(x.item, catalog), a.docRefs.join(", "), a.id];
  }
  let dol: ReconCell[] = ["", "", "", "", null, "", "", null, ""];
  if (x.line !== null) {
    const ln = x.line;
    dol = [
      ln.doNo || "", ln.docNo, ln.memberCode, ln.customerName, ln.trxnDate, ln.productCode || "", ln.productName || "",
      ln.delivered, ln.deliveryStatus,
    ];
  }
  return [x.result, ...appt, ...dol, x.remark];
}

function excelDate(d: IsoDate): Date {
  const { y, m, d: day } = dateParts(d);
  return new Date(Date.UTC(y, m - 1, day));
}

function solid(argb: string): ExcelJS.Fill {
  return { type: "pattern", pattern: "solid", fgColor: { argb } };
}

function writeTable(
  ws: ExcelJS.Worksheet,
  headers: string[],
  rows: Array<Array<ReconCell | Date>>,
  widths: number[],
  startRow: number,
): void {
  headers.forEach((title, i) => {
    const cell = ws.getCell(startRow, i + 1);
    cell.value = title;
    cell.fill = solid(HEADER_FILL);
    cell.font = { bold: true, color: { argb: HEADER_FONT_COLOR } };
    cell.alignment = { vertical: "middle", wrapText: true };
  });
  rows.forEach((row, r) => {
    row.forEach((value, c) => {
      if (value !== null) ws.getCell(startRow + 1 + r, c + 1).value = value;
    });
  });
  widths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
  if (rows.length > 0) {
    ws.autoFilter = { from: { row: startRow, column: 1 }, to: { row: startRow + rows.length, column: headers.length } };
  }
}

function reconSheet(ws: ExcelJS.Worksheet, rows: FlatRow[], catalog: Catalog, emptyNote: string): void {
  for (const [[first, last], title] of [[APPT_COLS, "APPOINTMENT"], [DO_COLS, "DO LISTING"]] as const) {
    ws.mergeCells(1, first, 1, last);
    const cell = ws.getCell(1, first);
    cell.value = title;
    cell.font = { bold: true };
    cell.alignment = { horizontal: "center" };
    cell.fill = solid(GROUP_FILL);
  }
  const values = rows.map((x) =>
    reconRowValues(x, catalog).map((v, i) => (DATE_COLS.includes(i + 1) && typeof v === "string" && v ? excelDate(v) : v)),
  );
  writeTable(ws, RECON_HEADERS, values, RECON_WIDTHS, 2);
  rows.forEach((x, i) => {
    const result = ws.getCell(3 + i, 1);
    result.fill = solid(RESULT_FILL[x.result]);
    result.font = { bold: true };
    for (const col of DATE_COLS) ws.getCell(3 + i, col).numFmt = "DD-MM-YYYY";
  });
  ws.views = [{ state: "frozen", xSplit: 1, ySplit: 2, topLeftCell: "B3" }];
  if (rows.length === 0) ws.getCell(3, 1).value = emptyNote;
}

async function toBytes(wb: ExcelJS.Workbook): Promise<Uint8Array> {
  const buf = await wb.xlsx.writeBuffer();
  return buf instanceof Uint8Array ? buf : new Uint8Array(buf as ArrayBuffer);
}

/** Three flat sheets with the same columns: rows to check, rows that tally, rows that were not checked. */
export async function buildReconWorkbookFromRows(rows: FlatRow[], catalog: Catalog): Promise<Uint8Array> {
  const excel = await loadExcelJs();
  const wb = new excel.Workbook();
  reconSheet(wb.addWorksheet(RECON_SHEETS[0]), rows.filter((x) => PROBLEMS.includes(x.result)), catalog, "Nothing to check - everything tallies.");
  reconSheet(wb.addWorksheet(RECON_SHEETS[1]), rows.filter((x) => x.result === TALLY), catalog, "No matched rows.");
  reconSheet(wb.addWorksheet(RECON_SHEETS[2]), rows.filter((x) => x.result === NOT_CHECKED), catalog, "None.");
  return toBytes(wb);
}

/** The recon report as .xlsx bytes. */
export async function buildReconWorkbook(res: ReconResult, catalog: Catalog): Promise<Uint8Array> {
  return buildReconWorkbookFromRows(flatRows(res, catalog), catalog);
}

/** An appointment as the list export needs it. */
export interface AppointmentExportRow {
  id: number;
  apptDate: IsoDate;
  timeStart: string | null;
  timeText: string;
  doctor: string | null;
  listDoctor: string | null;
  room: string;
  roomStaff: string;
  customerName: string;
  /** Full value; it is masked in the file. */
  nric: string;
  memberCode: string;
  tags: string[];
  agent: string;
  items: Array<{ treatmentCode: string | null; rawText: string }>;
  treatmentText: string;
  docRefs: string[];
  remarks: string;
  status: string;
  needsReview: boolean;
  sheetRef: string;
  source: string;
  createdVia: string;
}

export const APPOINTMENT_HEADERS = [
  "Appt #", "Date", "Time", "Doctor", "Sheet column", "Room", "Room staff", "Customer", "NRIC/Passport (masked)",
  "Member code", "Tags", "Agent / notes", "Treatments (standard)", "Codes", "As keyed", "Package / DO ref",
  "Remarks", "Status", "Needs review", "Source", "Created via",
];
const APPOINTMENT_WIDTHS = [7, 11, 7, 10, 11, 12, 12, 28, 16, 14, 9, 18, 36, 18, 34, 28, 40, 10, 8, 22, 10];

/** Standardised appointment list (one sheet, one row per appointment). NRIC / passport numbers are masked. */
export async function buildAppointmentsWorkbook(appts: AppointmentExportRow[], catalog: Catalog): Promise<Uint8Array> {
  const excel = await loadExcelJs();
  const wb = new excel.Workbook();
  const ws = wb.addWorksheet("Appointments");
  const rows = appts.map((a): ReconCell[] => {
    const codes = a.items.filter((i) => i.treatmentCode).map((i) => i.treatmentCode as string);
    const names = a.items.map((i) => (i.treatmentCode ? catalog.name(i.treatmentCode) : `?${i.rawText}`));
    return [
      a.id, a.apptDate, a.timeStart || a.timeText || "", a.doctor, a.listDoctor, a.room,
      a.roomStaff, a.customerName, maskId(a.nric), a.memberCode, a.tags.join(","), a.agent,
      names.join(", "), codes.join(", "), a.treatmentText, a.docRefs.join(", "),
      a.remarks, a.status, a.needsReview ? "yes" : "", a.sheetRef || a.source, a.createdVia,
    ];
  });
  writeTable(ws, APPOINTMENT_HEADERS, rows, APPOINTMENT_WIDTHS, 1);
  ws.views = [{ state: "frozen", ySplit: 1, topLeftCell: "A2" }];
  return toBytes(wb);
}

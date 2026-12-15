/**
 * Reading .xlsx files into plain grids of cell values.
 *
 * The parsers were written against openpyxl (`data_only=True`): each sheet is a rectangular grid where an empty
 * cell is `None`, text is `str`, a merged area only has a value in its top-left cell, and formula cells give
 * their cached result. This module produces the same grid from exceljs, so the parsers above it stay pure.
 */
import type ExcelJS from "exceljs";

import type { IsoDate } from "./dates";

type ExcelJsModule = typeof import("exceljs");
let excelJsPromise: Promise<ExcelJsModule> | null = null;

/**
 * exceljs is loaded on first use, so importing the engine (e.g. for `parsePeriod` in a client component)
 * does not pull a spreadsheet library into the bundle.
 */
export function loadExcelJs(): Promise<ExcelJsModule> {
  excelJsPromise ??= import("exceljs").then((m) => (m as { default?: ExcelJsModule }).default ?? m);
  return excelJsPromise;
}

/** Raw bytes of an .xlsx file. */
export type WorkbookData = ArrayBuffer | Uint8Array;

/** A date/time cell (Python: `datetime`). */
export interface CellDateTime {
  kind: "datetime";
  date: IsoDate;
  /** `HH:MM:SS` */
  time: string;
}

/** A cell value as the parsers see it. `null` = empty. */
export type Cell = string | number | boolean | CellDateTime | null;

export interface SheetData {
  title: string;
  state: "visible" | "hidden" | "veryHidden";
  /** `rows[r][c]`, zero-based; `rows[r]` is Excel row `r + 1`. Every row has the same length. */
  rows: Cell[][];
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function fromDate(d: Date): Cell {
  if (Number.isNaN(d.getTime())) return null;
  // exceljs converts Excel serial dates to UTC instants: the UTC fields are the wall-clock values in the sheet.
  const date = `${String(d.getUTCFullYear()).padStart(4, "0")}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  const time = `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
  return { kind: "datetime", date, time };
}

function fromValue(v: ExcelJS.CellValue | ExcelJS.CellFormulaValue["result"]): Cell {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  if (v instanceof Date) return fromDate(v);
  if ("richText" in v) return v.richText.map((r) => r.text).join("");
  if ("hyperlink" in v) return fromValue(v.text as ExcelJS.CellValue);
  if ("formula" in v || "sharedFormula" in v) return fromValue(v.result);
  if ("error" in v) return v.error;
  return null;
}

/** Load every sheet of a workbook as a grid of values, in tab order. */
export async function loadWorkbook(data: WorkbookData): Promise<SheetData[]> {
  const excel = await loadExcelJs();
  const wb = new excel.Workbook();
  await wb.xlsx.load(data as unknown as ExcelJS.Buffer);
  const MERGE = excel.ValueType.Merge;
  const sheets: SheetData[] = [];
  for (const ws of wb.worksheets) {
    const sparse: Cell[][] = [];
    let maxCol = 0;
    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      const cells: Cell[] = [];
      row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        // Only the top-left cell of a merged area carries the value.
        const value = cell.type === MERGE ? null : fromValue(cell.value);
        if (value !== null) {
          cells[colNumber - 1] = value;
          if (colNumber > maxCol) maxCol = colNumber;
        }
      });
      sparse[rowNumber - 1] = cells;
    });
    const rows: Cell[][] = [];
    for (let r = 0; r < sparse.length; r += 1) {
      const src = sparse[r];
      const row = new Array<Cell>(maxCol).fill(null);
      if (src) for (let c = 0; c < maxCol; c += 1) row[c] = src[c] ?? null;
      rows.push(row);
    }
    sheets.push({ title: ws.name, state: ws.state ?? "visible", rows });
  }
  return sheets;
}

/** Python's `repr()` of a float that is not a whole number (whole numbers print without ".0", see `pyStr`). */
function floatStr(n: number): string {
  if (!Number.isFinite(n)) return Number.isNaN(n) ? "nan" : n > 0 ? "inf" : "-inf";
  const [mantissa, expText] = n.toExponential().split("e");
  const exp = Number(expText);
  if (exp >= -4 && exp < 16) return String(n);
  return `${mantissa}e${exp < 0 ? "-" : "+"}${pad2(Math.abs(exp))}`;
}

/**
 * Python's `str(value)` for a cell. One known difference: openpyxl reads `12.0` in the file as a float and
 * prints "12.0", while here a whole number always prints as "12" (the original text is not available).
 */
export function pyStr(cell: Cell): string {
  if (cell === null) return "None";
  if (typeof cell === "string") return cell;
  if (typeof cell === "number") return Number.isInteger(cell) ? String(cell) : floatStr(cell);
  if (typeof cell === "boolean") return cell ? "True" : "False";
  return `${cell.date} ${cell.time}`;
}

/** Excel column letters for a 1-based column number (1 -> A, 27 -> AA). */
export function columnLetter(col: number): string {
  let out = "";
  let n = col;
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

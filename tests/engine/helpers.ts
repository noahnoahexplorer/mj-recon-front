import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import ExcelJS from "exceljs";

import {
  buildReconInputs,
  Catalog,
  DEFAULT_SETTINGS,
  DO_NO_COL,
  importWorkbook,
  makeSettings,
  mergeCoverage,
  parseDoListing,
  runRecon,
  type Coverage,
  type EngineSettings,
  type IsoDate,
  type ReconResult,
  type Resolution,
} from "@/lib/engine";

export const ROOT = path.resolve(__dirname, "..", "..");
export const CATALOG_CSV = path.join(ROOT, "catalog", "treatments.csv");
/** The real October workbooks (patient data, git-ignored). Tests that need them skip when they are absent. */
export const REAL_APPT = path.join(ROOT, "catalog", "Oct 2026.xlsx");
export const REAL_DO = path.join(ROOT, "catalog", "IssueDOListing.xlsx");
export const REFERENCE = path.join(ROOT, ".parity", "reference.json");

export const OCT: [IsoDate, IsoDate] = ["2026-10-01", "2026-10-31"];

/**
 * A recon row as the bot writes it. The bot's report has 17 columns; this one has an 18th, "DO No.", which the
 * bot's listing never had. Dropping it gives the row to compare with the Python reference.
 */
export function botRow<T>(row: T[]): T[] {
  return row.filter((_, i) => i !== DO_NO_COL - 1);
}

/** The sheet column (1-based) that holds the bot's column `c` (0-based). */
export function sheetCol(c: number): number {
  return c + 1 < DO_NO_COL ? c + 1 : c + 2;
}

export function loadCatalog(): Catalog {
  return Catalog.fromCsv(readFileSync(CATALOG_CSV, "utf-8"));
}

export function hasRealFiles(): boolean {
  return existsSync(REAL_APPT) && existsSync(REAL_DO);
}

export function readBytes(file: string): Uint8Array {
  return new Uint8Array(readFileSync(file));
}

/**
 * Named spot checks for the real October workbooks. They name patients, so they live in `.parity/` (git-ignored)
 * next to the Python reference, never in a test file.
 */
export const KNOWN_CASES = path.join(ROOT, ".parity", "known-cases.json");

export interface KnownCases {
  /** Appointments the sheet reader must produce: day of the month and the exact name (optionally the status). */
  import: Array<{ day: number; name: string; status?: string }>;
  /** Recon outcomes: appointment name + treatment code (+ day of the month) and what the result must be. */
  recon: Array<{ name: string; code: string; day?: number; status?: string; statusNot?: string; lagDays?: number; docNo?: string }>;
}

export function loadKnownCases(): KnownCases | null {
  if (!hasRealFiles() || !existsSync(KNOWN_CASES)) return null;
  return JSON.parse(readFileSync(KNOWN_CASES, "utf-8")) as KnownCases;
}

// ----------------------------------------------------------------------------- synthetic files (no patient data)

const DO_HEADER = [
  "No.", "Document No.", "Member Code", "Name", "Trxn Date", "Product Code", "Product Name", "QTY Ordered",
  "QTY Delivered", "QTY Left", "FOC QTY Ordered", "FOC QTY Delivered", "FOC QTY Left", "Delivery Status",
];

type Row = Array<string | number>;

async function bytes(wb: ExcelJS.Workbook): Promise<Uint8Array> {
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

/** A small workbook in the MJ sheet layout (two day tabs, Oct 2026). */
export async function makeApptWorkbook(): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("2710 (Tue)");
  const set = (sheet: ExcelJS.Worksheet, cells: Record<string, string>) => {
    for (const [ref, value] of Object.entries(cells)) sheet.getCell(ref).value = value;
  };
  set(ws, {
    B3: "Dr Ryan's", C3: "Room", D3: "Dr Tong's", E3: "Room", F3: "Nurse", G3: "Room",
    B4: "1.  \nNRIC/Passport no.:  \nTime: \nTreatment: \nRemarks: ",
    D4: "1. Alice Tan\nNRIC/Passport no.: 900101-14-1234\nTime:9.15am\nTreatment: Hepa + AOT 2/6\nPackage: HSCMW-KPMG-DO09001\nRemarks: cannulation by Dr Chang",
    E4: "VIP 3",
    D5: "2. Bob Lim (MJO)\nNRIC/Passport no.: \nTime:10am\nTreatment: NAD\nPackage: \nRemarks:",
    E5: "VIP 4",
    D6: "3. Carol Wong\nNRIC/Passport no.: \nTime:11am\nTreatment: Immune Booster Vit D Inj\nPackage: HSCMW-KPMG-DO09002\nRemarks:",
    D7: "4. Dan Koh\nNRIC/Passport no.: \nTime:11am\nTreatment: Immune Booster Vit D Inj\nPackage: HSCMW-KPMG-DO09002\nRemarks:",
    D8: "5. Eve Ng\nNRIC/Passport no.: \nTime:2pm\nTreatment: Cholesterol drip\nPackage: \nRemarks:",
    E8: "Postponed",
    D9: "VIP 3 12pm for video shooting",
    F4: "1. Fiona Lee\nNRIC/Passport no.: \nTime:3pm\nTreatment: Allergen Consultation\nRemarks:",
  });
  const ws2 = wb.addWorksheet("2810 (Wed)");
  set(ws2, {
    B3: "Dr Ryan's", C3: "Room", D3: "Dr Tong's", E3: "Room",
    D4: "1. Gina Ho\nNRIC/Passport no.: \nTime:1-2pm\nTreatment: AO NAD(no gluta)\nPackage: \nRemarks: *Dr Goh*",
    E4: "VIP 5 / Mira",
    B4: "1. Henry Yap\nNRIC/Passport no.: \nTime:12pm\nTreatment: aesthetic\nRemarks:",
  });
  return bytes(wb);
}

export const DO_ROWS: Row[] = [
  ["1.", "HSCMW-KPMG-RN09001", "MY00000001", "ALICE TAN", "27-10-2026", "HP1017", "HEPA (LIVER DETOX)", 1, 1, 0, 0, 0, 0, "Completed"],
  ["1.", "HSCMW-KPMG-RN09001", "MY00000001", "ALICE TAN", "27-10-2026", "HP1016", "ANTIOXIDANT IV", 1, 1, 0, 0, 0, 0, "Completed"],
  ["2.", "HSCMW-KPMG-CB09002", "MY00000002", "CAROL WONG", "27-10-2026", "IB001", "IMMUNE BOOSTER", 2, 2, 0, 0, 0, 0, "Completed"],
  ["2.", "HSCMW-KPMG-CB09002", "MY00000002", "CAROL WONG", "27-10-2026", "HP1023", "VIT D3", 2, 2, 0, 0, 0, 0, "Completed"],
  ["3.", "HSCMW-KPMG-CB09003", "MY00000003", "HENRY YAP", "30-10-2026", "TT1001", "BOTOX 1 AREA", 1, 0, 1, 0, 0, 0, "Pending"],
  ["4.", "HSCMW-KPMG-CB09004", "MY00000004", "WALK IN", "28-10-2026", "SUPP001", "NTC PHOSCHOL PLUS", 4, 4, 0, 0, 0, 0, "Completed"],
];

export async function makeDoListing(extraRows: Row[] = []): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  ws.addRow(["IssueDOListing"]);
  ws.addRow(DO_HEADER);
  for (const r of [...DO_ROWS, ...extraRows]) ws.addRow(r);
  return bytes(wb);
}

// ----------------------------------------------------------------------------- a tiny stand-in for the database

export interface Scenario {
  settings?: Partial<EngineSettings>;
  resolutions?: Resolution[];
  /** appointment id -> status */
  statuses?: Record<number, string>;
  coverage?: Coverage;
  window?: [IsoDate, IsoDate];
  now?: string;
}

/** Appointment workbook + DO listing held in memory, numbered the way a fresh database would number them. */
export class Fixture {
  constructor(
    readonly catalog: Catalog,
    readonly appointments: Awaited<ReturnType<typeof importWorkbook>>,
    readonly listing: Awaited<ReturnType<typeof parseDoListing>>,
  ) {}

  static async load(appt: Uint8Array, dol: Uint8Array, filename = "Oct 2026.xlsx", catalog = loadCatalog()): Promise<Fixture> {
    const appointments = await importWorkbook(appt, catalog, DEFAULT_SETTINGS, { filename, today: "2026-12-04" });
    return new Fixture(catalog, appointments, await parseDoListing(dol));
  }

  coverage(): Coverage {
    const { dateMin, dateMax } = this.listing;
    return mergeCoverage(dateMin && dateMax ? [[dateMin, dateMax]] : []);
  }

  inputs(statuses: Record<number, string> = {}) {
    const built = buildReconInputs(this.appointments.appointments, this.listing.lines);
    for (const a of built.appts) if (statuses[a.id]) a.status = statuses[a.id];
    return built;
  }

  recon(scenario: Scenario = {}): ReconResult {
    const [start, end] = scenario.window ?? OCT;
    const { appts, items, lines } = this.inputs(scenario.statuses);
    return runRecon({
      appts,
      items,
      lines,
      resolutions: scenario.resolutions ?? [],
      catalog: this.catalog,
      settings: makeSettings(scenario.settings),
      start,
      end,
      coverage: scenario.coverage ?? this.coverage(),
      now: scenario.now ?? "2026-11-01T09:00:00",
    });
  }
}

export function findItem(res: ReconResult, name: string, code: string, day?: number) {
  const hit = res.items.find(
    (r) => r.item.appt.customerName === name && r.item.code === code && (day === undefined || Number(r.item.appt.apptDate.slice(8)) === day),
  );
  if (!hit) throw new Error(`${name} ${code} not in results`);
  return hit;
}

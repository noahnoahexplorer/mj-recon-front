/** Recon output: one flat row per appointment treatment / DO line, problems on the first sheet. */
import ExcelJS from "exceljs";
import { beforeAll, describe, expect, test } from "vitest";

import {
  buildReconWorkbook,
  coverageLabel,
  DO_ONLY,
  flatRows,
  NO_DO,
  NOT_CHECKED,
  NOT_TALLY,
  periodLabel,
  PROBLEMS,
  RECON_HEADERS,
  RECON_SHEETS,
  statusLabel,
  summarize,
  TALLY,
  treatmentLabel,
  type FlatResult,
  type FlatRow,
} from "@/lib/engine";

import { Fixture, loadCatalog, makeApptWorkbook, makeDoListing } from "./helpers";

const catalog = loadCatalog();

function find(rows: FlatRow[], name: string, result?: FlatResult): FlatRow[] {
  return rows.filter((x) => x.item !== null && x.item.item.appt.customerName === name && (result === undefined || x.result === result));
}

describe("flat recon rows", () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await Fixture.load(await makeApptWorkbook(), await makeDoListing(), "Oct 2026 sample.xlsx", catalog);
  });

  test("each treatment is one row with a plain result", () => {
    const rows = flatRows(f.recon(), catalog);
    expect(find(rows, "Gina Ho", NO_DO).length).toBe(2); // AO + NAD, nothing in the listing
    const henry = find(rows, "Henry Yap")[0];
    expect(henry.result).toBe(NOT_TALLY);
    expect(henry.remark).toBe("Bill found but DO not issued: qty delivered 0, qty left 1");
    expect(henry.line?.docNo.endsWith("CB09003")).toBe(true);
    expect([...find(rows, "Alice Tan"), ...find(rows, "Dan Koh")].every((x) => x.result === TALLY)).toBe(true);
    expect(find(rows, "Bob Lim")[0]).toMatchObject({ result: NOT_CHECKED, remark: "Billed by other entity (e.g. MJO): Tagged MJO - DO issued in another system" });
    expect(find(rows, "Eve Ng")[0]).toMatchObject({ result: NOT_CHECKED, remark: "Cancelled / postponed / no-show: Appointment postponed" });
    expect(find(rows, "Fiona Lee")[0].remark).toBe("No DO required (consultation): Consultation - no DO expected");
    expect(rows.map((x) => x.day)).toEqual([...rows.map((x) => x.day)].sort());
    expect(treatmentLabel(find(rows, "Alice Tan")[0].item!, catalog)).toBe("HEPA (LIVER DETOX) (2/6)");
  });

  test("a delivered treatment with no appointment", async () => {
    const extra = await Fixture.load(
      await makeApptWorkbook(),
      await makeDoListing([["5.", "HSCMW-KPMG-RN09005", "MY00000009", "ZOE CHIN", "28-10-2026", "HP1050", "VITAMIN C IV", 1, 1, 0, 0, 0, 0, "Completed"]]),
      "Oct 2026 sample.xlsx",
      catalog,
    );
    const res = extra.recon();
    const rows = flatRows(res, catalog);
    const only = rows.filter((x) => x.result === DO_ONLY);
    expect(only.map((x) => x.line?.customerName)).toEqual(["ZOE CHIN"]);
    expect(only[0].item).toBeNull();
    const sum = summarize(res, catalog, rows);
    expect(sum).toMatchObject({ noDo: 2, notTally: 1, doOnly: 1, tally: 6, notChecked: 3, toCheck: 4, hasCoverage: true });
    expect(sum.notCheckedBreakdown).toEqual([
      { status: "OUT_OF_SCOPE", label: "MJO", count: 1 },
      { status: "NO_DO_REQUIRED", label: "consultation", count: 1 },
      { status: "NOT_PERFORMED", label: "cancelled/postponed", count: 1 },
    ]);
    expect(sum.noDoRows.map((x) => x.item?.item.code)).toEqual(["AO", "NAD"]);
    expect([sum.period, sum.coverage]).toEqual(["01 Oct – 31 Oct 2026", "27 Oct–30 Oct 2026"]);
  });

  test("labels", () => {
    expect(statusLabel("MATCHED")).toBe("✅ DO found");
    expect(statusLabel("WHATEVER")).toBe("WHATEVER");
    expect(periodLabel({ start: "2026-10-27", end: "2026-10-27" })).toBe("Tue 27 Oct 2026");
    expect(coverageLabel({ coverage: { intervals: [], lastUploadAt: null, lastUploadFile: null } })).toBe("no DO listing uploaded yet");
  });

  test("the Excel is three flat sheets with the same columns", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildReconWorkbook(f.recon(), catalog)) as unknown as ExcelJS.Buffer);
    expect(wb.worksheets.map((ws) => ws.name)).toEqual([...RECON_SHEETS]);
    const values = (ws: ExcelJS.Worksheet, row: number) => RECON_HEADERS.map((_, i) => ws.getCell(row, i + 1).value);
    const dataRows = (ws: ExcelJS.Worksheet) => Array.from({ length: ws.rowCount - 2 }, (_, i) => values(ws, 3 + i));
    for (const ws of wb.worksheets) expect(values(ws, 2)).toEqual(RECON_HEADERS);
    const check = wb.getWorksheet("To check")!;
    const results = dataRows(check).map((r) => r[0] as FlatResult);
    expect(results.length).toBe(3);
    expect(results.every((r) => PROBLEMS.includes(r))).toBe(true);
    const gina = dataRows(check).find((r) => r[3] === "Gina Ho")!;
    expect(gina[0]).toBe(NO_DO);
    expect([gina[8] ?? "", gina[9] ?? ""]).toEqual(["", ""]); // appointment side filled, DO side empty
    expect(gina[1]).toEqual(new Date(Date.UTC(2026, 9, 28)));
    expect(check.getCell(3, 2).numFmt).toBe("DD-MM-YYYY");
    expect(dataRows(wb.getWorksheet("Tally OK")!).every((r) => r[0] === TALLY)).toBe(true);
    expect(dataRows(wb.getWorksheet("Not checked")!).every((r) => r[0] === NOT_CHECKED)).toBe(true);
    expect(check.autoFilter).toBe("A2:R5");
  });

  test("an empty sheet says so", async () => {
    const empty = new Fixture(catalog, { appointments: [], notes: [], warnings: [], dates: [], year: 2026, month: 10 }, f.listing);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildReconWorkbook(empty.recon(), catalog)) as unknown as ExcelJS.Buffer);
    expect(wb.getWorksheet("Tally OK")!.getCell(3, 1).value).toBe("No matched rows.");
    expect(wb.getWorksheet("Not checked")!.getCell(3, 1).value).toBe("None.");
    // The delivered treatment lines have no appointment at all now.
    expect(wb.getWorksheet("To check")!.rowCount).toBeGreaterThan(2);
  });
});

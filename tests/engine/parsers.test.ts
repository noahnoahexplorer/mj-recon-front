import ExcelJS from "exceljs";
import { describe, expect, test } from "vitest";

import {
  DEFAULT_SETTINGS,
  importSheets,
  importWorkbook,
  loadWorkbook,
  looksLikeAppointmentSheets,
  looksLikeDoSheets,
  makeSettings,
  parseBlock,
  parseDoListing,
  parseDoSheets,
  parseRoom,
  sheetDate,
  splitProduct,
  type SheetData,
} from "@/lib/engine";

import { pyStr } from "@/lib/engine/xlsx";

import { hasRealFiles, loadCatalog, loadKnownCases, makeApptWorkbook, makeDoListing, readBytes, REAL_APPT, REAL_DO } from "./helpers";

const catalog = loadCatalog();

async function bytes(wb: ExcelJS.Workbook): Promise<Uint8Array> {
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

describe("appointment workbook", () => {
  test("synthetic workbook", async () => {
    const data = await makeApptWorkbook();
    const sheets = await loadWorkbook(data);
    expect(looksLikeAppointmentSheets(sheets)).toBe(true);
    expect(looksLikeDoSheets(sheets)).toBe(false);
    const res = await importWorkbook(data, catalog, DEFAULT_SETTINGS, { filename: "Oct 2026 sample.xlsx" });
    expect([res.year, res.month]).toEqual([2026, 10]);
    const byName = new Map(res.appointments.map((p) => [p.customerName, p]));
    expect(new Set(byName.keys())).toEqual(
      new Set(["Alice Tan", "Bob Lim", "Carol Wong", "Dan Koh", "Eve Ng", "Fiona Lee", "Gina Ho", "Henry Yap"]),
    );
    const alice = byName.get("Alice Tan")!;
    expect(alice.apptDate).toBe("2026-10-27");
    expect(alice.timeStart).toBe("09:15");
    expect(alice.items.map((i) => i.code)).toEqual(["HEPA", "AO"]);
    expect(alice.items[0].sessionNo).toBe(2);
    expect([alice.doctor, alice.listDoctor]).toEqual(["Dr Chang", "Dr Tong"]);
    expect(alice.room).toBe("VIP 3");
    expect(alice.nric).toBe("900101-14-1234");
    expect(alice.docRefs).toEqual(["HSCMW-KPMG-DO09001"]);
    expect(alice.sheetRef).toBe("2710 (Tue)!D4");
    expect(alice.sourceKey).toBe("xlsx:2026-10-27:Dr Tong:ALICE TAN:09:15");
    expect(byName.get("Bob Lim")!.tags).toEqual(["MJO"]);
    expect(byName.get("Eve Ng")!.status).toBe("postponed");
    expect(byName.get("Fiona Lee")!.listDoctor).toBe("Nurse");
    const gina = byName.get("Gina Ho")!;
    expect([gina.doctor, gina.room, gina.roomStaff]).toEqual(["Dr Goh", "VIP 5", "Mira"]);
    expect(gina.items.map((i) => i.code)).toEqual(["AO", "NAD"]);
    expect(res.notes.some((n) => n.includes("video shooting"))).toBe(true);
    expect(res.dates).toEqual(["2026-10-27", "2026-10-28"]);
  });

  test("re-reading the same workbook gives the same keys (re-import updates, never duplicates)", async () => {
    const data = await makeApptWorkbook();
    const a = await importWorkbook(data, catalog, DEFAULT_SETTINGS, { filename: "Oct 2026.xlsx" });
    const b = await importWorkbook(data, catalog, DEFAULT_SETTINGS, { filename: "Oct 2026.xlsx" });
    expect(a.appointments.length).toBe(8);
    expect(b.appointments.map((p) => p.sourceKey)).toEqual(a.appointments.map((p) => p.sourceKey));
    expect(new Set(a.appointments.map((p) => p.sourceKey)).size).toBe(8);
    expect(b).toEqual(a);
  });

  test("month and year: caller, file name, or inferred from the tab names", async () => {
    const data = await makeApptWorkbook();
    const none = await importWorkbook(data, catalog, DEFAULT_SETTINGS, { today: "2026-12-04" });
    expect([none.year, none.month]).toEqual([2026, 10]); // 27 Oct 2026 is a Tuesday, 28 Oct a Wednesday
    const forced = await importWorkbook(data, catalog, DEFAULT_SETTINGS, { filename: "book.xlsx", year: 2026, month: 11 });
    expect(forced.appointments).toEqual([]);
    expect(forced.warnings).toEqual([
      "Skipped sheet '2710 (Tue)': cannot read the date from its name.",
      "Skipped sheet '2810 (Wed)': cannot read the date from its name.",
    ]);
  });

  test("hidden sheets, merged cells, rich text and duplicates", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("0311 (Tue)");
    ws.getCell("A2").value = "Dr Ryan's (on leave)";
    ws.getCell("B2").value = "Room";
    ws.getCell("A3").value = { richText: [{ text: "1. Ivy " }, { font: { bold: true }, text: "Chan\nTime: 3pm\nTreatment: NAD" }] };
    ws.mergeCells("A4:B4"); // a merged cell only has a value in its top-left corner
    ws.getCell("A4").value = "2. Jay Ooi\nTime: 4pm\nTreatment: NAD";
    ws.getCell("A5").value = "3. Ivy Chan (amy)\nTime: 3pm\nTreatment: AO";
    ws.getCell("A6").value = "4. Ken Yeo";
    ws.getCell("A7").value = "Time: 5pm";
    ws.getCell("A8").value = "Treatment: Hepa";
    ws.getCell("B6").value = "vip2 sofa";
    const hidden = wb.addWorksheet("0411 (Wed)");
    hidden.state = "hidden";
    hidden.getCell("A2").value = "Dr Tong";
    hidden.getCell("A3").value = "1. Nobody\nTime: 1pm\nTreatment: NAD";
    wb.addWorksheet("Summary").getCell("A1").value = "Dr Tong";
    const res = await importWorkbook(await bytes(wb), catalog, DEFAULT_SETTINGS, { filename: "Nov 2026.xlsx" });
    expect(res.appointments.map((p) => [p.customerName, p.timeStart, p.items.map((i) => i.code), p.room])).toEqual([
      ["Ivy Chan", "15:00", ["NAD"], ""],
      ["Jay Ooi", "16:00", ["NAD"], ""],
      ["Ken Yeo", "17:00", ["HEPA"], "VIP 2 (sofa)"],
    ]);
    expect(res.appointments[2].sheetRef).toBe("0311 (Tue)!A6");
    expect(res.warnings).toEqual([
      "Duplicate entry skipped: Ivy Chan on 2026-11-03 (0311 (Tue)!A5)",
      "Skipped sheet 'Summary': cannot read the date from its name.",
    ]);
    expect(res.dates).toEqual(["2026-11-03"]);
  });

  test("a configurable doctor list", () => {
    const settings = makeSettings({ doctors: ["Dr Lim", "Dr Tong", "Nurse"] });
    const sheets: SheetData[] = [{
      title: "0512 (Sat)",
      state: "visible",
      rows: [
        ["Dr Lim's", "Room", "Dr Tong", "Room", "Dr Ryan"],
        [
          "1. Mei Ling\nTime: 10am\nTreatment: AO\nRemarks: cannulation by dr tong",
          "VIP 1",
          "1. Raj Kumar\nTime: 11am\nTreatment: NAD\nRemarks: done by Dr Lim",
          null,
          "1. Lost Soul\nTime: 1pm\nTreatment: NAD",
        ],
      ],
    }];
    const res = importSheets(sheets, catalog, settings, { filename: "Dec 2026.xlsx" });
    expect(res.appointments.map((p) => [p.customerName, p.listDoctor, p.doctor])).toEqual([
      ["Mei Ling", "Dr Lim", "Dr Tong"],
      ["Raj Kumar", "Dr Tong", "Dr Tong"], // "done by Dr Lim" is about one item, not the attending doctor
    ]);
  });

  test("blocks and rooms", () => {
    const p = parseBlock(
      "3.  LIM AH SENG (MJO) (amy)\nNRIC/Passport no.: 900101-10-5678\nTime:1:30pm\nTreatment: Hepa +Aot 3/6\n" +
        "Package: HSCMW-KPMG-DO01234\nRemarks:(cannulation by Dr Chang) add on B12",
      catalog,
      DEFAULT_SETTINGS,
      "Dr Tong",
    )!;
    expect(p).toMatchObject({
      customerName: "LIM AH SENG", tags: ["MJO"], agent: "amy", nric: "900101-10-5678", timeText: "1:30pm",
      timeStart: "13:30", doctor: "Dr Chang", listDoctor: "Dr Tong", docRefs: ["HSCMW-KPMG-DO01234"], status: "scheduled",
      needsReview: false,
    });
    expect(p.items.map((i) => [i.code, i.sessionNo, i.sessionTotal, i.fromRemarks])).toEqual([
      ["HEPA", 3, 6, false], ["AO", 3, 6, false], ["B12", null, null, true],
    ]);
    expect(parseBlock("1.  \nNRIC/Passport no.:  \nTime: \nTreatment: \nRemarks: ", catalog, DEFAULT_SETTINGS)).toBeNull();
    const unknown = parseBlock("Zed friend\nTime: 2pm\nTreatment: hydrafacial", catalog, DEFAULT_SETTINGS)!;
    expect(unknown.needsReview).toBe(true);
    expect(unknown.reviewNotes).toEqual([
      "Unrecognised treatment: hydrafacial",
      "Customer not named (friend of another customer)",
    ]);
    expect(parseRoom("vip3")).toEqual({ room: "VIP 3", staff: "", status: null });
    expect(parseRoom("VIP 2 sofa / Mira")).toEqual({ room: "VIP 2 (sofa)", staff: "Mira", status: null });
    expect(parseRoom("tresure")).toEqual({ room: "Tresure", staff: "", status: null });
    expect(parseRoom("Postponed")).toEqual({ room: "", staff: "", status: "postponed" });
    expect(parseRoom("Aesthetic room")).toEqual({ room: "Aesthetic room", staff: "", status: null });
    expect(parseRoom(null)).toEqual({ room: "", staff: "", status: null });
  });

  // Two things the December 2026 sheet does that the bot's reader never saw.
  test("a misspelt 'posponed' in the room cell, and a public holiday tab", () => {
    expect(parseRoom("posponed")).toEqual({ room: "", staff: "", status: "postponed" });
    expect(parseRoom("Posponed ")).toEqual({ room: "", staff: "", status: "postponed" });
    expect(sheetDate("PH 2512 (Fri)", 2026, 12)).toBe("2026-12-25");
    expect(sheetDate("PH 1112 (Fri)", 2026, 12)).toBe("2026-12-11");
    expect(sheetDate("ph 1112 (Thu)", 2026, 12)).toBeNull(); // the weekday still has to agree
    expect(sheetDate("Phone list", 2026, 12)).toBeNull();
  });

  test.skipIf(!hasRealFiles())("real workbook", async () => {
    const res = await importWorkbook(readBytes(REAL_APPT), catalog, DEFAULT_SETTINGS, { filename: "Oct 2026.xlsx" });
    expect(res.dates.length).toBe(23);
    expect(res.appointments.length).toBeGreaterThanOrEqual(160);
    // Named spot checks (a block split across six rows, a postponed visit) are in .parity/known-cases.json.
    for (const c of loadKnownCases()?.import ?? []) {
      const hit = res.appointments.find((p) => Number(p.apptDate!.slice(8)) === c.day && p.customerName === c.name);
      expect(hit, `known import case on day ${c.day}`).toBeDefined();
      if (c.status) expect(hit!.status, `known import case on day ${c.day}`).toBe(c.status);
    }
  });
});

describe("reading cells", () => {
  test("formulas, links, dates, numbers, booleans and merged cells read the way openpyxl reads them", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Cells");
    ws.getCell("A1").value = { formula: "1+1", result: 2 };
    ws.getCell("B1").value = { formula: 'A1&"x"', result: "2x" };
    ws.getCell("C1").value = { text: "MJ site", hyperlink: "https://example.com" };
    ws.getCell("D1").value = new Date(Date.UTC(2026, 9, 27, 14, 30, 5));
    ws.getCell("E1").value = 2.5;
    ws.getCell("F1").value = true;
    ws.getCell("G1").value = { error: "#N/A" };
    ws.getCell("H1").value = { richText: [{ text: "Dr " }, { font: { italic: true }, text: "Tong" }] };
    ws.getCell("A3").value = "merged";
    ws.mergeCells("A3:C4");
    ws.getCell("E5").value = 1e21;
    ws.getCell("F5").value = 0.00001;
    ws.getCell("G5").value = 1234567890123;
    const [sheet] = await loadWorkbook(await bytes(wb));
    expect(sheet.title).toBe("Cells");
    expect(sheet.rows.length).toBe(5);
    expect(sheet.rows.every((r) => r.length === 8)).toBe(true);
    expect(sheet.rows[0]).toEqual([2, "2x", "MJ site", { kind: "datetime", date: "2026-10-27", time: "14:30:05" }, 2.5, true, "#N/A", "Dr Tong"]);
    expect(sheet.rows[0].map(pyStr)).toEqual(["2", "2x", "MJ site", "2026-10-27 14:30:05", "2.5", "True", "#N/A", "Dr Tong"]);
    expect(sheet.rows[1]).toEqual(new Array(8).fill(null));
    expect(sheet.rows[2].slice(0, 3)).toEqual(["merged", null, null]);
    expect(sheet.rows[3].slice(0, 3)).toEqual([null, null, null]);
    expect(sheet.rows[4].slice(4, 7).map(pyStr)).toEqual(["1e+21", "1e-05", "1234567890123"]);
  });
});

describe("DO listing", () => {
  test("synthetic listing", async () => {
    const data = await makeDoListing();
    expect(looksLikeDoSheets(await loadWorkbook(data))).toBe(true);
    const d = await parseDoListing(data);
    expect([d.lines.length, d.docCount]).toEqual([6, 4]);
    expect([d.dateMin, d.dateMax]).toEqual(["2026-10-27", "2026-10-30"]);
    expect([d.headerRow, d.title]).toEqual([2, "IssueDOListing"]);
    expect(d.lines[4]).toMatchObject({ productCode: "TT1001", qtyDelivered: 0, qtyLeft: 1, deliveryStatus: "Pending", lineKey: "HSCMW-KPMG-CB09003|TT1001|1", row: 7 });
    expect(d.lines[0].customerKey).toBe("ALICE TAN");
  });

  test("continuation rows, repeated products, real dates, text numbers and a DO No. column", () => {
    const sheets: SheetData[] = [{
      title: "Export",
      state: "visible",
      rows: [
        [null, null, null, null, null, null, null, null, null],
        ["Doc No.", "Member ID", "Customer Name", "Date", "Item Code", "Item Name", "Delivered Qty", "FOC QTY Delivered", "QTY Left", "FOC Left", "Status", "DO Number"],
        ["rn1", "my1", "Ann Lee", { kind: "datetime", date: "2026-11-02", time: "00:00:00" }, "hp1016", "ANTIOXIDANT IV", "1,000", 1, 0, 0, "Completed", "do-1"],
        [null, null, null, null, "HP1016", "ANTIOXIDANT IV", 2, null, "x", 0, "Completed", null],
        [null, null, null, null, "HP1017", "HEPA", 1.5, 0.5, 1, 1, "Partial", null],
        ["RN2", null, "Bo Tan", "3/11/2026", null, null, 0, 0, 0, 0, "", null],
        ["RN3", null, "No Date", "soon", "HP1016", "ANTIOXIDANT IV", 1, 0, 0, 0, "", null],
        [null, null, null, null, null, null, 5, null, null, null, null, null],
      ],
    }];
    const d = parseDoSheets(sheets);
    expect(d.warnings).toEqual(["Row 7: missing document no. or date - skipped."]);
    expect(d.lines.map((ln) => [ln.docNo, ln.memberCode, ln.customerName, ln.trxnDate, ln.productCode, ln.qtyDelivered, ln.focDelivered, ln.qtyLeft, ln.focLeft, ln.lineKey, ln.doNo, ln.row])).toEqual([
      ["RN1", "MY1", "Ann Lee", "2026-11-02", "HP1016", 1000, 1, 0, 0, "RN1|HP1016|1", "DO-1", 3],
      ["RN1", "MY1", "Ann Lee", "2026-11-02", "HP1016", 2, 0, 0, 0, "RN1|HP1016|2", null, 4],
      ["RN1", "MY1", "Ann Lee", "2026-11-02", "HP1017", 1.5, 0.5, 1, 1, "RN1|HP1017|1", null, 5],
      ["RN2", "", "Bo Tan", "2026-11-03", null, 0, 0, 0, 0, "RN2|-|1", null, 6],
    ]);
    expect([d.docCount, d.dateMin, d.dateMax, d.headerRow, d.title]).toEqual([2, "2026-11-02", "2026-11-03", 2, "Export"]);
  });

  // The per-DO export ('DOListing'). Names and numbers are invented; the layout is the real one.
  test("per-DO export: a row per DO, product code and name in one cell, further products on the rows below", () => {
    const view = "\n                View\n            ";
    const pad = (s: string) => `\n                ${s}\n            `;
    const sheets: SheetData[] = [{
      title: "Sheet1",
      state: "visible",
      rows: [
        ["DOListing", null, null, null, null, null, null, null, null, null, null, null],
        ["No.", "Trx", "DO No.", "Ref No", "Buyer Code", "Buyer Name", "Product", "QTY Issue", "Trxn Date", "Remark", "Status", "Printed"],
        ["1.", view, pad("hscmw-kpmg-do09001"), "HSCMW-KPMG-RN09001", "my0001", "ALICE TAN", "• HP1016 -\n        ANTIOXIDANT IV", 1, "01-12-2026", "1. Alice Tan\nNRIC/Passport no.: 900101-14-1234\nTime:2pm", "Active", "No"],
        [null, null, null, null, null, null, "• HP1018 -\n        NAD+", 1, null, null, null, null],
        [null, null, null, null, null, null, "• HSS049 -\n        BLOOD TEST - FULL BLOOD COUNT", 0, null, null, null, null],
        // The same bill again a week later: another DO, so another line, not a replacement.
        ["2.", view, pad("HSCMW-KPMG-DO09002"), "HSCMW-KPMG-RN09001", "MY0001", "ALICE TAN", "• HP1016 -\n        ANTIOXIDANT IV", 1, "08-12-2026", null, "Active", "Yes"],
        ["3.", view, pad("HSCMW-KPMG-DO09003"), "HSCMW-KPMG-CB09002", "MY0002", "Bob Lim", "• SUPP001 -\n        VITA-MIX PLUS", "4", { kind: "datetime", date: "2026-12-09", time: "00:00:00" }, "self collect", "Active", "No"],
        [null, null, null, null, null, null, "• SUPP001 -\n        VITA-MIX PLUS", 2, null, null, null, null],
        // No date: the DO and the product row under it are skipped, and do not fall to the DO above.
        ["4.", view, pad("HSCMW-KPMG-DO09004"), "HSCMW-KPMG-CB09003", "MY0003", "Carol Wong", "• HP1017 -\n        HEPA (LIVER DETOX)", 1, null, null, "Active", "No"],
        [null, null, null, null, null, null, "• HP1023 -\n        VIT D3", 1, null, null, null, null],
        // No Ref No: the DO is its own document.
        ["5.", view, pad("HSCMW-KPMG-DO09005"), null, "MY0004", "Dan Koh", "Consultation", 1, "10-12-2026", null, "Active", "No"],
        [null, null, null, null, null, null, null, null, null, null, null, null],
      ],
    }];
    expect(looksLikeDoSheets(sheets)).toBe(true);
    const d = parseDoSheets(sheets);
    expect(d.warnings).toEqual(["Row 9: missing date - skipped."]);
    expect(d.lines.map((ln) => [ln.doNo, ln.docNo, ln.memberCode, ln.customerName, ln.trxnDate, ln.productCode, ln.productName, ln.qtyDelivered, ln.lineKey, ln.row])).toEqual([
      ["HSCMW-KPMG-DO09001", "HSCMW-KPMG-RN09001", "MY0001", "ALICE TAN", "2026-12-01", "HP1016", "ANTIOXIDANT IV", 1, "HSCMW-KPMG-DO09001|HP1016|1", 3],
      ["HSCMW-KPMG-DO09001", "HSCMW-KPMG-RN09001", "MY0001", "ALICE TAN", "2026-12-01", "HP1018", "NAD+", 1, "HSCMW-KPMG-DO09001|HP1018|1", 4],
      ["HSCMW-KPMG-DO09001", "HSCMW-KPMG-RN09001", "MY0001", "ALICE TAN", "2026-12-01", "HSS049", "BLOOD TEST - FULL BLOOD COUNT", 0, "HSCMW-KPMG-DO09001|HSS049|1", 5],
      ["HSCMW-KPMG-DO09002", "HSCMW-KPMG-RN09001", "MY0001", "ALICE TAN", "2026-12-08", "HP1016", "ANTIOXIDANT IV", 1, "HSCMW-KPMG-DO09002|HP1016|1", 6],
      ["HSCMW-KPMG-DO09003", "HSCMW-KPMG-CB09002", "MY0002", "Bob Lim", "2026-12-09", "SUPP001", "VITA-MIX PLUS", 4, "HSCMW-KPMG-DO09003|SUPP001|1", 7],
      ["HSCMW-KPMG-DO09003", "HSCMW-KPMG-CB09002", "MY0002", "Bob Lim", "2026-12-09", "SUPP001", "VITA-MIX PLUS", 2, "HSCMW-KPMG-DO09003|SUPP001|2", 8],
      ["HSCMW-KPMG-DO09005", "HSCMW-KPMG-DO09005", "MY0004", "Dan Koh", "2026-12-10", null, "Consultation", 1, "HSCMW-KPMG-DO09005|-|1", 11],
    ]);
    // Nothing the export does not have, and nothing from the Remark column (it carries pasted bookings).
    for (const ln of d.lines) {
      expect([ln.qtyLeft, ln.focDelivered, ln.focLeft, ln.deliveryStatus]).toEqual([0, 0, 0, "Active"]);
      expect(JSON.stringify(ln)).not.toContain("900101");
    }
    expect(d.lines[0].customerKey).toBe("ALICE TAN");
    expect([d.perDo, d.docCount, d.dateMin, d.dateMax, d.headerRow, d.title]).toEqual([true, 4, "2026-12-01", "2026-12-10", 2, "DOListing"]);
  });

  test("the bill-line export is not taken for the per-DO one, with or without a DO No. column", async () => {
    expect((await parseDoListing(await makeDoListing())).perDo).toBe(false);
    const d = parseDoSheets([{
      title: "Export",
      state: "visible",
      rows: [
        ["Document No.", "DO No.", "Name", "Trxn Date", "Product Code", "Product Name", "QTY Delivered"],
        ["RN1", "DO-1", "Ann Lee", "02-11-2026", "HP1016", "ANTIOXIDANT IV", 1],
      ],
    }]);
    expect([d.perDo, d.lines[0].lineKey, d.lines[0].doNo]).toEqual([false, "RN1|HP1016|1", "DO-1"]);
  });

  test("splitting the Product cell", () => {
    expect(splitProduct("• HP1030 -\n        PLAQX & GLUTA IV")).toEqual(["HP1030", "PLAQX & GLUTA IV"]);
    expect(splitProduct("• EYE001 -\n        KIDS SERIES-TWINKLE PLUS")).toEqual(["EYE001", "KIDS SERIES-TWINKLE PLUS"]);
    expect(splitProduct("hss049 - BLOOD TEST - FULL BLOOD COUNT")).toEqual(["HSS049", "BLOOD TEST - FULL BLOOD COUNT"]);
    expect(splitProduct("AB-12 -\n NAME")).toEqual(["AB-12", "NAME"]);
    expect(splitProduct("• HP1016 -")).toEqual(["HP1016", null]);
    expect(splitProduct("X-RAY")).toEqual([null, "X-RAY"]);
    expect(splitProduct("BLOOD TEST - FULL")).toEqual([null, "BLOOD TEST - FULL"]);
    expect(splitProduct("  ")).toEqual([null, null]);
  });

  test("a file that is not a DO listing", async () => {
    const d = await parseDoListing(await makeApptWorkbook());
    expect(d.lines).toEqual([]);
    expect(d.warnings).toEqual(["No header row with 'Document No.', 'Trxn Date' and 'Product Code' found."]);
  });

  test.skipIf(!hasRealFiles())("real listing", async () => {
    const d = await parseDoListing(readBytes(REAL_DO));
    expect([d.lines.length, d.docCount]).toEqual([207, 129]);
  });
});

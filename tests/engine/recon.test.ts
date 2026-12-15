import { beforeAll, describe, expect, test } from "vitest";

import {
  coverageCovers,
  coverageEnd,
  coverageEndFor,
  coverageStart,
  FOC_NO_DO,
  makeRAppt,
  makeResolution,
  makeRItem,
  makeRLine,
  makeSettings,
  flatRows,
  MATCHED,
  MATCHED_DO,
  MATCHED_FUZZY,
  MATCHED_MANUAL,
  MATCHED_REF,
  MATCHED_SUBST,
  mergeCoverage,
  MISSING_DO,
  NO_DO_REQUIRED,
  NOT_PERFORMED,
  NOT_TALLY,
  OTHER_OUTLET,
  OUT_OF_SCOPE,
  PENDING_DO,
  POSSIBLE_DUP,
  productKind,
  reconInputWindow,
  RESOLVED,
  RETAIL,
  runRecon,
  SUGGESTED,
  TALLY,
  type RAppt,
  type RItem,
  type RLine,
} from "@/lib/engine";

import { findItem, Fixture, loadCatalog, loadKnownCases, makeApptWorkbook, makeDoListing, OCT, readBytes, REAL_APPT, REAL_DO } from "./helpers";

const catalog = loadCatalog();

describe("synthetic month", () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await Fixture.load(await makeApptWorkbook(), await makeDoListing(), "Oct 2026 sample.xlsx", catalog);
  });

  test("every status in one small month", () => {
    const res = f.recon();
    expect(findItem(res, "Alice Tan", "HEPA").status).toBe(MATCHED);
    expect(findItem(res, "Alice Tan", "AO").status).toBe(MATCHED);
    expect(findItem(res, "Carol Wong", "IB").status).toBe(MATCHED);
    // Dan Koh shares DO no. HSCMW-KPMG-DO09002 with Carol -> billed under Carol's CB (qty 2)
    expect(findItem(res, "Dan Koh", "IB").status).toBe(MATCHED_REF);
    expect(findItem(res, "Dan Koh", "VITD").status).toBe(MATCHED_REF);
    expect(findItem(res, "Bob Lim", "NAD").status).toBe(OUT_OF_SCOPE);
    expect(findItem(res, "Eve Ng", "CHOL").status).toBe(NOT_PERFORMED);
    expect(findItem(res, "Fiona Lee", "ALLERGEN_CONSULT").status).toBe(NO_DO_REQUIRED);
    expect(findItem(res, "Henry Yap", "AESTHETIC").status).toBe(PENDING_DO); // billed 30 Oct, qty delivered 0
    expect(findItem(res, "Gina Ho", "AO").status).toBe(MISSING_DO);
    // retail line is not a treatment DO
    expect(res.lines.some((lr) => lr.status === RETAIL)).toBe(true);
  });

  test("a CS decision and a status change", () => {
    const gina = findItem(f.recon(), "Gina Ho", "AO");
    const resolutions = [makeResolution({ target: "item", resolution: "do_issued", appointmentId: gina.item.appt.id, treatmentCode: "AO", note: "keyed today" })];
    const resolved = findItem(f.recon({ resolutions }), "Gina Ho", "AO");
    expect(resolved.status).toBe(RESOLVED);
    expect(resolved.reason).toBe("DO issued now");
    expect(resolved.resolution?.note).toBe("keyed today");
    // The decision is per treatment: the NAD on the same appointment is still missing.
    expect(findItem(f.recon({ resolutions }), "Gina Ho", "NAD").status).toBe(MISSING_DO);
    const noShow = f.recon({ resolutions, statuses: { [gina.item.appt.id]: "no_show" } });
    expect(findItem(noShow, "Gina Ho", "NAD").status).toBe(NOT_PERFORMED);
    expect(findItem(noShow, "Gina Ho", "AO").reason).toBe("Appointment no-show");
  });

  test("the inputs are not modified and the result is repeatable", () => {
    const { appts, items, lines } = f.inputs();
    const snapshot = JSON.stringify({ appts, lines });
    const run = () => runRecon({ appts, items, lines, resolutions: [], catalog, settings: makeSettings(), start: OCT[0], end: OCT[1], coverage: f.coverage(), now: "x" });
    const a = run();
    const b = run();
    expect(JSON.stringify({ appts, lines })).toBe(snapshot);
    expect(b).toEqual(a);
    expect(a.generatedAt).toBe("x");
  });
});

describe("matching rules", () => {
  const settings = makeSettings();
  const coverage = mergeCoverage([["2026-10-01", "2026-10-31"]]);
  let nextId = 0;
  const appt = (init: Partial<RAppt> & { customerName: string; apptDate: string; altNames?: string[] }): RAppt => makeRAppt({ id: ++nextId, ...init });
  const item = (a: RAppt, code: string | null, extra: Partial<RItem> = {}): RItem => makeRItem({ id: ++nextId, appt: a, code, raw: (code ?? "x").toLowerCase(), ...extra });
  const line = (init: Partial<RLine> & { docNo: string; customerName: string; trxnDate: string; productCode: string }, n = 1): RLine =>
    makeRLine({ id: ++nextId, lineKey: `${init.docNo}|${init.productCode}|${n}`, productName: init.productCode, delivered: 1, pending: 0, ...init });
  const run = (items: RItem[], lines: RLine[], extra: Partial<Parameters<typeof runRecon>[0]> = {}) =>
    runRecon({ items, lines, resolutions: [], catalog, settings, start: OCT[0], end: OCT[1], coverage, now: "t", ...extra });

  test("date window: a DO may be keyed up to 7 days late; a single bill at most 14 days early, a package a year", () => {
    const a = appt({ customerName: "Ann Lee", apptDate: "2026-10-10" });
    const nad = item(a, "NAD");
    const on = (trxnDate: string, qty: Pick<Partial<RLine>, "delivered" | "pending"> = {}) =>
      run([nad], [line({ docNo: "RN1", customerName: "ANN LEE", trxnDate, productCode: "HP1018", ...qty })]).items[0];
    expect(on("2026-10-17")).toMatchObject({ status: MATCHED, lagDays: 7, score: 100 });
    expect(on("2026-10-18").status).toBe(MISSING_DO);
    expect(on("2026-09-26")).toMatchObject({ status: MATCHED, lagDays: -14 });
    expect(on("2026-09-25").status).toBe(MISSING_DO);
    // 6-session package bought in January, one session used so far (1 delivered, 5 left).
    expect(on("2026-01-05", { delivered: 1, pending: 5 })).toMatchObject({ status: MATCHED, lagDays: -278 });
    expect(on("2025-10-09", { delivered: 1, pending: 5 }).status).toBe(MISSING_DO);
  });

  test("each delivered unit covers one visit; the rest of a package is a balance", () => {
    const visits = ["2026-10-05", "2026-10-12", "2026-10-19"].map((d) => item(appt({ customerName: "Ben Ong", apptDate: d }), "HEPA"));
    const pkg = line({ docNo: "CB7", customerName: "BEN ONG", trxnDate: "2026-10-01", productCode: "HP1017", delivered: 2, pending: 4 });
    const res = run(visits, [pkg]);
    expect(res.items.map((r) => r.status)).toEqual([MATCHED, MATCHED, PENDING_DO]);
    expect(res.items[2].reason).toBe("CB7 has HP1017 with qty delivered 2 / left 4 (n/a)");
    expect(res.lines.map((lr) => [lr.status, lr.units])).toEqual([["PACKAGE_BALANCE", 3]]);
  });

  test("names: exact, spelt differently, same member code, different person", () => {
    const mk = (name: string, memberCode = "") => item(appt({ customerName: name, apptDate: "2026-10-10", memberCode }), "NAD");
    const dol = (name: string, memberCode = "") => line({ docNo: `RN-${name}`, customerName: name, trxnDate: "2026-10-10", productCode: "HP1018", memberCode });
    expect(run([mk("Ong Beng Wee")], [dol("ONG BENG KING")]).items[0]).toMatchObject({ status: MATCHED_FUZZY, reason: "Name on DO: ONG BENG KING" });
    expect(run([mk("Victor Tan")], [dol("TAN WEI SHEN VICTOR")]).items[0].status).toBe(MATCHED);
    expect(run([mk("Kristi", "MY12345678")], [dol("CHAI MEI HUA", "MY12345678")]).items[0]).toMatchObject({ status: MATCHED, score: 92 });
    const stranger = run([mk("Kristi")], [dol("CHAI MEI HUA")]);
    // The only unlinked NAD near that date: offered as a possible match, on both sides.
    expect(stranger.items[0]).toMatchObject({ status: SUGGESTED, suggestion: { lineKey: "RN-CHAI MEI HUA|HP1018|1", source: "rule" } });
    expect(stranger.lines[0]).toMatchObject({ status: "DO_NO_APPT", reason: `Possible match: Kristi on 10 Oct (#${stranger.items[0].item.appt.id})` });
    // Rejecting that match leaves a plain miss.
    const rejected = run([stranger.items[0].item], [dol("CHAI MEI HUA")], {
      resolutions: [makeResolution({ target: "item", resolution: "reject_match", appointmentId: stranger.items[0].item.appt.id, treatmentCode: "NAD", doLineKey: "RN-CHAI MEI HUA|HP1018|1" })],
    });
    expect(rejected.items[0].status).toBe(SUGGESTED); // rejection only blocks automatic matching, not the hint
    const confirmed = run([stranger.items[0].item], [dol("CHAI MEI HUA")], {
      resolutions: [makeResolution({ target: "item", resolution: "manual_match", appointmentId: stranger.items[0].item.appt.id, treatmentCode: "NAD", doLineKey: "RN-CHAI MEI HUA|HP1018|1" })],
    });
    expect(confirmed.items[0]).toMatchObject({ status: MATCHED_MANUAL, reason: "Confirmed by CS" });
    expect(confirmed.lines).toEqual([]);
  });

  test("related product, other outlet, staff / FOC, duplicates", () => {
    const plaqx = item(appt({ customerName: "Sudarmono", apptDate: "2026-10-10" }), "PLAQX");
    const chol = line({ docNo: "RN5", customerName: "SUDARMONO HALIM", trxnDate: "2026-10-10", productCode: "HP1025", productName: "CHOLESTEROL THERAPY" });
    expect(run([plaqx], [chol]).items[0]).toMatchObject({ status: MATCHED_SUBST, reason: "Booked PLAQX & GLUTA IV, DO has CHOLESTEROL THERAPY" });

    const other = item(appt({ customerName: "Tan Su", apptDate: "2026-10-10", docRefs: ["MJM-HQ-CB00195"] }), "AO");
    const tresure = item(appt({ customerName: "Lee Mei", apptDate: "2026-10-10", packageText: "under Tresure" }), "AO");
    const home = item(appt({ customerName: "Ng Hui", apptDate: "2026-10-10", packageText: "tresure", docRefs: ["HSCMW-KPMG-DO01700"] }), "AO");
    const staff = item(appt({ customerName: "Siti", apptDate: "2026-10-10", tags: ["STAFF"] }), "AO");
    const foc = item(appt({ customerName: "Wong Li", apptDate: "2026-10-10", tags: ["FOC"] }), "AO");
    const res = run([other, tresure, home, staff, foc], []);
    expect(res.items.map((r) => [r.status, r.reason])).toEqual([
      [OTHER_OUTLET, "Ref MJM-HQ-CB00195"],
      [OTHER_OUTLET, "Package under 'Tresure'"],
      [MISSING_DO, "DO no. noted on appointment: HSCMW-KPMG-DO01700"],
      ["STAFF_NO_DO", "Staff treatment with no DO"],
      [FOC_NO_DO, "FOC treatment with no DO (FOC qty)"],
    ]);

    const first = appt({ customerName: "Hew Boon", apptDate: "2026-10-01" });
    const again = appt({ customerName: "Hew Boon", apptDate: "2026-10-02" });
    const dup = run([item(first, "AO"), item(again, "AO")], [line({ docNo: "RN9", customerName: "HEW BOON", trxnDate: "2026-10-01", productCode: "HP1016" })]);
    expect(dup.items.map((r) => r.status)).toEqual([MATCHED, POSSIBLE_DUP]);
    expect(dup.items[1].reason).toBe(`Same customer & treatment on 01 Oct (#${first.id}) (matched to RN9)`);
  });

  // The per-DO listing carries the DO number: the number written on the appointment is then the link.
  describe("matching by DO no.", () => {
    const DO1 = "HSCMW-KPMG-DO09001";
    const DO2 = "HSCMW-KPMG-DO09002";
    const dol = (doNo: string | null, init: Partial<RLine> & { customerName: string; trxnDate: string; productCode: string }, n = 1): RLine =>
      line({ docNo: "HSCMW-KPMG-RN09001", doNo, ...init, lineKey: `${doNo ?? "RN"}|${init.productCode}|${n}` });
    const rows = (res: ReturnType<typeof run>) => flatRows(res, catalog).map((x) => [x.result, x.remark]);

    test("the DO no. on the appointment wins over the name, and over the date window", () => {
      // Booked as "Teo Mei Lan", the DO is under "TEO MEI LEN": a name-only match would be a guess.
      const a = appt({ customerName: "Teo Mei Lan", apptDate: "2026-10-10", docRefs: [DO1] });
      const res = run([item(a, "AO")], [dol(DO1, { customerName: "TEO MEI LEN", trxnDate: "2026-10-11", productCode: "HP1016" })]);
      expect(res.items[0]).toMatchObject({ status: MATCHED_DO, lagDays: 1, reason: "" });
      expect(rows(res)).toEqual([[TALLY, ""]]);

      // Billed under a relative: still the DO on the booking, and the remark says whose name it is under.
      const b = appt({ customerName: "Lim Ah Moi", apptDate: "2026-10-10", docRefs: [DO1] });
      const fam = run([item(b, "AO")], [dol(DO1, { customerName: "TAN BOON HUAT", trxnDate: "2026-10-10", productCode: "HP1016" })]);
      expect(fam.items[0]).toMatchObject({ status: MATCHED_DO, reason: `DO no. ${DO1} matches; name on DO: TAN BOON HUAT` });
      expect(rows(fam)).toEqual([[TALLY, `DO no. ${DO1} matches; name on DO: TAN BOON HUAT`]]);

      // A DO dated 20 days after the visit is outside the name window (7 days), but the number is on the booking.
      const late = dol(DO1, { customerName: "TEO MEI LEN", trxnDate: "2026-10-30", productCode: "HP1016" });
      expect(run([item(a, "AO")], [late]).items[0]).toMatchObject({ status: MATCHED_DO, lagDays: 20 });
      expect(run([item(appt({ customerName: "Teo Mei Len", apptDate: "2026-10-10" }), "AO")], [late]).items[0].status).toBe(MISSING_DO);
    });

    test("the booking's own DO is taken, not another DO of the same customer that is nearer in date", () => {
      const a = appt({ customerName: "Ann Lee", apptDate: "2026-10-10", docRefs: [DO2] });
      const near = dol(DO1, { customerName: "ANN LEE", trxnDate: "2026-10-10", productCode: "HP1018" });
      const own = dol(DO2, { customerName: "ANN LEE", trxnDate: "2026-10-13", productCode: "HP1018" });
      const res = run([item(a, "NAD")], [near, own]);
      expect(res.items[0]).toMatchObject({ status: MATCHED_DO, lagDays: 3 });
      expect(res.items[0].line?.doNo).toBe(DO2);
      // The other DO is a delivered treatment with no appointment.
      expect(res.lines.map((lr) => [lr.line.doNo, lr.status])).toEqual([[DO1, "DO_NO_APPT"]]);
    });

    test("one unit covers one visit: a second booking with the same DO no. is not covered by it", () => {
      const first = appt({ customerName: "Ben Ong", apptDate: "2026-10-05", docRefs: [DO1] });
      const second = appt({ customerName: "Ben Ong", apptDate: "2026-10-19", docRefs: [DO1] });
      const res = run([item(first, "HEPA"), item(second, "HEPA")], [dol(DO1, { customerName: "BEN ONG", trxnDate: "2026-10-05", productCode: "HP1017" })]);
      expect(res.items.map((r) => r.status)).toEqual([MATCHED_DO, MISSING_DO]);
      expect(rows(res)[1]).toEqual([NOT_TALLY, "Appointment has a DO no. but nothing matching in this DO listing"]);
      // A DO that issued two units covers both.
      const two = run([item(first, "HEPA"), item(second, "HEPA")], [dol(DO1, { customerName: "BEN ONG", trxnDate: "2026-10-05", productCode: "HP1017", delivered: 2 })]);
      expect(two.items.map((r) => r.status)).toEqual([MATCHED_DO, MATCHED_DO]);
    });

    test("the DO has another product: the related one is 'product differs', an unrelated one is no match", () => {
      const a = appt({ customerName: "Dan Koh", apptDate: "2026-10-10", docRefs: [DO1] });
      const chol = dol(DO1, { customerName: "SOMEONE ELSE", trxnDate: "2026-10-10", productCode: "HP1025", productName: "CHOLESTEROL THERAPY" });
      const res = run([item(a, "PLAQX")], [chol]);
      expect(res.items[0]).toMatchObject({ status: MATCHED_SUBST, reason: "Booked PLAQX & GLUTA IV, DO has CHOLESTEROL THERAPY" });
      expect(rows(res)).toEqual([[NOT_TALLY, "Product differs: appointment PLAQX & GLUTA IV, DO listing CHOLESTEROL THERAPY"]]);
      const nad = dol(DO1, { customerName: "SOMEONE ELSE", trxnDate: "2026-10-10", productCode: "HP1018" });
      expect(run([item(a, "AO")], [nad]).items[0].status).toBe(MISSING_DO);
    });

    test("a DO no. that is not in the listing, or a listing without DO numbers, leaves the name matching as it was", () => {
      const a = appt({ customerName: "Ann Lee", apptDate: "2026-10-10", docRefs: ["HSCMW-KPMG-DO01700"] });
      // The listing has DO numbers, but not this one: matched by name as before.
      expect(run([item(a, "NAD")], [dol(DO1, { customerName: "ANN LEE", trxnDate: "2026-10-10", productCode: "HP1018" })]).items[0].status).toBe(MATCHED);
      // The bill-line listing (no DO numbers at all).
      expect(run([item(a, "NAD")], [dol(null, { customerName: "ANN LEE", trxnDate: "2026-10-10", productCode: "HP1018" })]).items[0].status).toBe(MATCHED);
      expect(run([item(a, "NAD")], [dol(null, { customerName: "SOMEONE ELSE", trxnDate: "2026-10-10", productCode: "HP1018" })]).items[0].status).toBe(SUGGESTED);
    });

    test("a booking that names its own DO is not offered a line of another DO as a possible match", () => {
      const other = dol(DO1, { customerName: "SOMEONE ELSE", trxnDate: "2026-10-10", productCode: "HP1018" });
      // No DO no. on the booking: the only unlinked NAD+ near the date is still offered.
      expect(run([item(appt({ customerName: "Ann Lee", apptDate: "2026-10-10" }), "NAD")], [other]).items[0].status).toBe(SUGGESTED);
      // The booking says its DO is another one, which this listing does not have.
      const a = appt({ customerName: "Ann Lee", apptDate: "2026-10-10", docRefs: ["HSCMW-KPMG-DO01700"] });
      const res = run([item(a, "NAD")], [other]);
      expect(res.items[0]).toMatchObject({ status: MISSING_DO, line: null });
      expect(rows(res)[0]).toEqual([NOT_TALLY, "Appointment has a DO no. but nothing matching in this DO listing"]);
      expect(res.lines.map((lr) => lr.status)).toEqual(["DO_NO_APPT"]);
      // The booking names the bill the DO was issued from: that DO is still a possible match.
      const billed = appt({ customerName: "Ann Lee", apptDate: "2026-10-10", docRefs: ["HSCMW-KPMG-RN09001"] });
      expect(run([item(billed, "NAD")], [other]).items[0].status).toBe(SUGGESTED);
    });

    test("'Not a match' on a DO-number match is respected", () => {
      const a = appt({ customerName: "Ann Lee", apptDate: "2026-10-10", docRefs: [DO1] });
      const it = item(a, "NAD");
      const ln = dol(DO1, { customerName: "SOMEONE ELSE", trxnDate: "2026-10-10", productCode: "HP1018" });
      const rejected = makeResolution({ target: "item", resolution: "reject_match", appointmentId: a.id, treatmentCode: "NAD", doLineKey: ln.lineKey });
      expect(run([it], [ln], { resolutions: [rejected] }).items[0].status).not.toBe(MATCHED_DO);
    });
  });

  test("items outside the report window are context only", () => {
    const sep = appt({ customerName: "Kim Wah", apptDate: "2026-09-29", docRefs: ["HSCMW-KPMG-DO01600"] });
    const oct = appt({ customerName: "Lim Ah Moi", apptDate: "2026-10-01", docRefs: ["HSCMW-KPMG-DO01600"] });
    const bill = line({ docNo: "CB3", customerName: "KIM WAH", trxnDate: "2026-09-29", productCode: "HP1016", delivered: 2, pending: 0 });
    const res = run([item(sep, "AO"), item(oct, "AO")], [bill]);
    expect(res.items.map((r) => [r.item.appt.id, r.status, r.reason])).toEqual([
      [oct.id, MATCHED_REF, "Billed under KIM WAH (same DO no. on appointment)"],
    ]);
    expect(res.appts.map((a) => a.id)).toEqual([oct.id]);
    expect(res.lines).toEqual([]); // the September bill is outside the window
  });

  test("helpers", () => {
    expect(productKind(null, catalog, settings)).toBe("none");
    expect(productKind("HP9999", catalog, settings)).toBe("treatment");
    expect(productKind("SUPP001", catalog, settings)).toBe("retail");
    expect(reconInputWindow("2026-10-01", "2026-10-31", settings)).toEqual({
      apptFrom: "2026-08-02", apptTo: "2026-10-31", lineFrom: "2025-08-02", lineTo: "2026-11-07",
    });
    const cov = mergeCoverage([["2026-10-16", "2026-10-31"], ["2026-10-01", "2026-10-15"], ["2026-12-01", "2026-12-05"]], "ts", "f.xlsx");
    expect(cov).toEqual({ intervals: [["2026-10-01", "2026-10-31"], ["2026-12-01", "2026-12-05"]], lastUploadAt: "ts", lastUploadFile: "f.xlsx" });
    expect([coverageStart(cov), coverageEnd(cov)]).toEqual(["2026-10-01", "2026-12-05"]);
    expect([coverageCovers(cov, "2026-11-01"), coverageCovers(cov, "2026-10-31")]).toEqual([false, true]);
    expect([coverageEndFor(cov, "2026-10-20"), coverageEndFor(cov, "2026-11-20")]).toEqual(["2026-10-31", null]);
    expect(coverageStart(mergeCoverage([]))).toBeNull();
  });
});

// Spot checks on the real October files, one per kind of outcome. The cases name patients, so they are read from
// .parity/known-cases.json (git-ignored) and the test skips when the workbooks or that file are absent.
const known = loadKnownCases();

describe.skipIf(!known)("October sample: known cases", () => {
  test("known cases", async () => {
    const f = await Fixture.load(readBytes(REAL_APPT), readBytes(REAL_DO), "Oct 2026.xlsx", catalog);
    const res = f.recon();
    const cases = known!.recon;
    expect(cases.length).toBeGreaterThan(0);
    cases.forEach((c, i) => {
      const hit = findItem(res, c.name, c.code, c.day);
      const label = `known case ${i + 1}: ${c.code}${c.day ? ` on day ${c.day}` : ""}`;
      if (c.status) expect(hit.status, label).toBe(c.status);
      if (c.statusNot) expect(hit.status, label).not.toBe(c.statusNot);
      if (c.lagDays !== undefined) expect(hit.lagDays, label).toBe(c.lagDays);
      if (c.docNo) expect(hit.line?.docNo, label).toBe(c.docNo);
    });
    // Default (no grace): the last days of the month are flagged like any other day.
    expect(res.items.every((r) => r.status !== "AWAITING_DO")).toBe(true);
  });
});

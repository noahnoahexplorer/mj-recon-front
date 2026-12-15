/** Optional grace period (doGraceDays > 0): items inside it are 'awaiting', not 'missing'. Off by default. */
import { describe, expect, test } from "vitest";

import {
  AWAITING_DO,
  businessDaysAfter,
  DEFAULT_SETTINGS,
  doDueDate,
  isBusinessDay,
  makeRAppt,
  makeRItem,
  makeRLine,
  makeSettings,
  MATCHED,
  mergeCoverage,
  MISSING_DO,
  PENDING_DO,
  runRecon,
  statusGroup,
  type RLine,
} from "@/lib/engine";

import { loadCatalog } from "./helpers";

const catalog = loadCatalog();

test("business-day helpers", () => {
  const s = makeSettings({ doGraceDays: 2 }); // Tue-Sat working days
  expect(doDueDate(s, "2026-10-29")).toBe("2026-10-31"); // Thu -> Sat
  expect(doDueDate(s, "2026-10-30")).toBe("2026-11-03"); // Fri -> Tue (Sun/Mon off)
  expect(doDueDate(s, "2026-10-31")).toBe("2026-11-04"); // Sat -> Wed
  expect(businessDaysAfter(s, "2026-10-31", "2026-11-03")).toBe(1);
  const hol = makeSettings({ doGraceDays: 2, publicHolidays: ["2026-11-03"] });
  expect(doDueDate(hol, "2026-10-30")).toBe("2026-11-04");
  expect(isBusinessDay(s, "2026-11-01")).toBe(false); // Sunday
  expect(doDueDate(DEFAULT_SETTINGS, "2026-10-30")).toBe("2026-10-30"); // no grace: due the same day
});

function run(apptDate: string, covEnd: string, line: RLine | null = null, grace = 2) {
  const a = makeRAppt({ id: 1, apptDate, customerName: "Alice Tan" });
  const item = makeRItem({ id: 1, appt: a, code: "NAD", raw: "nad" });
  return runRecon({
    items: [item],
    lines: line ? [line] : [],
    resolutions: [],
    catalog,
    settings: makeSettings({ doGraceDays: grace }),
    start: "2026-10-01",
    end: covEnd,
    coverage: mergeCoverage([["2026-10-01", covEnd]]),
  }).items[0];
}

describe("grace period", () => {
  test("unmatched within grace is awaiting", () => {
    let r = run("2026-10-30", "2026-10-31");
    expect([r.status, r.dueDate, statusGroup(r.status)]).toEqual([AWAITING_DO, "2026-11-03", "wait"]);
    expect(r.reason).toBe("No DO yet - CS has until Tue 03 Nov (2 working days)");
    r = run("2026-10-29", "2026-10-31");
    expect([r.status, r.dueDate]).toEqual([MISSING_DO, "2026-10-31"]);
  });

  test("pending bill within grace is awaiting", () => {
    const line = makeRLine({
      id: 1, lineKey: "CB1|HP1018|1", docNo: "CB1", customerName: "ALICE TAN", trxnDate: "2026-10-31",
      productCode: "HP1018", productName: "NAD+", delivered: 0, pending: 1, deliveryStatus: "Pending",
    });
    let r = run("2026-10-31", "2026-10-31", line);
    expect(r.status).toBe(AWAITING_DO);
    expect(r.line).not.toBeNull();
    expect(r.reason).toBe("Billed (CB1), DO not issued yet - CS has until Wed 04 Nov");
    r = run("2026-10-27", "2026-10-31", { ...line, trxnDate: "2026-10-27" });
    expect(r.status).toBe(PENDING_DO);
  });

  test("a delivered DO matches even within grace", () => {
    const line = makeRLine({
      id: 1, lineKey: "RN1|HP1018|1", docNo: "RN1", customerName: "ALICE TAN", trxnDate: "2026-10-31",
      productCode: "HP1018", productName: "NAD+", delivered: 1, pending: 0, deliveryStatus: "Completed",
    });
    expect(run("2026-10-31", "2026-10-31", line).status).toBe(MATCHED);
  });

  test("grace zero flags immediately", () => {
    expect(DEFAULT_SETTINGS.doGraceDays).toBe(0); // default
    expect(run("2026-10-31", "2026-10-31", null, 0).status).toBe(MISSING_DO);
  });
});

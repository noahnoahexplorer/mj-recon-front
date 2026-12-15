/**
 * Parity with the Telegram bot's Python engine.
 *
 * `scripts/parity/dump_reference.py` runs the bot's own code on the October sample workbooks and writes
 * `.parity/reference.json`. This suite replays the same files through the TypeScript port and requires the
 * output to be identical: every cell read, every parsed appointment, every DO line, every recon status, reason
 * and remark, in ten scenarios (default, grace periods, resolutions, status changes, other windows/settings).
 *
 * The workbooks and the reference contain patient data and are git-ignored, so the suite skips itself (with a
 * message) when they are not there.
 */
import { existsSync, readFileSync } from "node:fs";

import ExcelJS from "exceljs";
import { describe, expect, test } from "vitest";

import {
  actionItems,
  APPOINTMENT_HEADERS,
  blockFields,
  buildAppointmentsWorkbook,
  buildReconWorkbook,
  byDoctor,
  byTreatment,
  canonicalDoctor,
  Catalog,
  classifyItem,
  counts,
  DEFAULT_SETTINGS,
  DO_ONLY,
  findDocRefs,
  findMemberCodes,
  flatRows,
  fmtDate,
  inferAttending,
  inferYearMonth,
  itemSession,
  loadWorkbook,
  makeResolution,
  makeSettings,
  maskId,
  nameKey,
  nameScore,
  nameVariants,
  NO_DO,
  normAlias,
  NOT_CHECKED,
  NOT_TALLY,
  parseApptPeriod,
  parseDateExpr,
  parseNameLine,
  parsePeriod,
  parseRoom,
  parseTime,
  periodLabel,
  PROBLEMS,
  ratio,
  DO_NO_COL,
  RECON_HEADERS,
  RECON_SHEETS,
  reconRowValues,
  reviewItems,
  reviewLines,
  sheetDate,
  statusGroup,
  strftime,
  stripDocRefs,
  summarize,
  TALLY,
  tokenSetRatio,
  tokenSortRatio,
  waitingItems,
  weekday,
  ymFromFilename,
  type AppointmentExportRow,
  type Cell,
  type Coverage,
  type EngineSettings,
  type FlatRow,
  type ItemMatch,
  type ParsedAppt,
  type ReconResult,
  type Resolution,
} from "@/lib/engine";
import { pyStr } from "@/lib/engine/xlsx";

import { botRow, Fixture, hasRealFiles, loadCatalog, readBytes, REAL_APPT, REAL_DO, REFERENCE, sheetCol } from "./helpers";

type Json = null | string | number | boolean | Json[] | { [key: string]: Json };
type Obj = { [key: string]: Json };

const missing = !hasRealFiles()
  ? "the sample workbooks are not in catalog/"
  : !existsSync(REFERENCE)
    ? ".parity/reference.json is missing - run scripts/parity/dump_reference.py"
    : "";
if (missing) console.warn(`[parity] skipped: ${missing}`);

const ref = (missing ? {} : JSON.parse(readFileSync(REFERENCE, "utf-8"))) as Obj;
const units = (ref.units ?? {}) as { [key: string]: Json[][] };

function itemRef(i: ItemMatch): Obj {
  return {
    code: i.code, raw: i.raw, session_no: i.sessionNo, session_total: i.sessionTotal,
    note: i.note, fuzzy: i.fuzzy, from_remarks: i.fromRemarks,
  };
}

function apptRef(p: ParsedAppt): Obj {
  return {
    appt_date: p.apptDate, time_text: p.timeText, time_start: p.timeStart, customer_name: p.customerName,
    alt_names: p.altNames, nric: p.nric, member_code: p.memberCode, doctor: p.doctor, list_doctor: p.listDoctor,
    room: p.room, room_staff: p.roomStaff, agent: p.agent, tags: p.tags, doc_refs: p.docRefs,
    package_text: p.packageText, treatment_text: p.treatmentText, remarks: p.remarks, status: p.status,
    items: p.items.map(itemRef), needs_review: p.needsReview, review_notes: p.reviewNotes, raw_text: p.rawText,
    source: p.source, source_key: p.sourceKey, sheet_ref: p.sheetRef,
  };
}

function resolutionRef(r: Resolution | null): Json {
  if (!r) return null;
  return {
    target: r.target, resolution: r.resolution, appointment_id: r.appointmentId, treatment_code: r.treatmentCode,
    do_line_key: r.doLineKey, note: r.note,
  };
}

/** Python setting names -> EngineSettings. */
function settingsFrom(over: Obj): Partial<EngineSettings> {
  const map: Record<string, keyof EngineSettings> = {
    do_grace_days: "doGraceDays", public_holidays: "publicHolidays", business_weekdays: "businessWeekdays",
    name_strict: "nameStrict", name_fuzzy: "nameFuzzy", match_late_days: "matchLateDays",
    match_early_days_single: "matchEarlyDaysSingle", match_early_days_package: "matchEarlyDaysPackage",
    duplicate_window_days: "duplicateWindowDays", out_of_scope_tags: "outOfScopeTags",
    other_outlet_keywords: "otherOutletKeywords", home_doc_prefixes: "homeDocPrefixes",
    treatment_product_prefixes: "treatmentProductPrefixes",
  };
  const out: Record<string, Json> = {};
  for (const [k, v] of Object.entries(over)) {
    if (!map[k]) throw new Error(`unmapped setting ${k}`);
    out[map[k]] = v;
  }
  return out as Partial<EngineSettings>;
}

function resultRef(res: ReconResult, catalog: Catalog, settings: EngineSettings): Obj {
  const rows = flatRows(res, catalog);
  // The October listing has no DO numbers: the "DO No." column must be empty, and without it the row is the bot's.
  const sheet = (pick: (x: FlatRow) => boolean) =>
    rows.filter(pick).map((x) => {
      const values = reconRowValues(x, catalog);
      expect(values[DO_NO_COL - 1]).toBe("");
      return botRow(values);
    });
  return {
    items: res.items.map((r) => ({
      appt_id: r.item.appt.id, item_id: r.item.id, code: r.item.code, status: r.status, group: statusGroup(r.status),
      reason: r.reason, line_key: r.line ? r.line.lineKey : null, lag_days: r.lagDays, score: r.score, hints: r.hints,
      due_date: r.dueDate, suggestion: r.suggestion ? { line_key: r.suggestion.lineKey, source: r.suggestion.source } : null,
      resolution: resolutionRef(r.resolution), session: itemSession(r.item),
    })),
    lines: res.lines.map((lr) => ({
      line_key: lr.line.lineKey, status: lr.status, units: lr.units, kind: lr.kind, reason: lr.reason,
      group: statusGroup(lr.status), resolution: resolutionRef(lr.resolution),
    })),
    appts: res.appts.map((a) => a.id),
    counts: counts(res),
    by_doctor: byDoctor(res, settings) as unknown as Json,
    by_treatment: byTreatment(res, catalog) as unknown as Json,
    action_items: actionItems(res).map((r) => r.item.id),
    waiting_items: waitingItems(res).map((r) => r.item.id),
    review_items: reviewItems(res).map((r) => r.item.id),
    review_lines: reviewLines(res).map((lr) => [lr.line.lineKey, lr.status]),
    grace_days: res.graceDays,
    flat_rows: rows.map((x) => ({
      result: x.result, remark: x.remark, day: x.day, item_id: x.item ? x.item.item.id : null,
      line_key: x.line ? x.line.lineKey : null,
    })),
    recon_rows: {
      "To check": sheet((x) => PROBLEMS.includes(x.result)),
      "Tally OK": sheet((x) => x.result === TALLY),
      "Not checked": sheet((x) => x.result === NOT_CHECKED),
    },
    period_label: periodLabel(res),
  };
}

describe.skipIf(Boolean(missing))("parity with the Python engine", () => {
  const catalog = missing ? (null as unknown as Catalog) : loadCatalog();
  let fixture: Fixture;
  const load = async () => (fixture ??= await Fixture.load(readBytes(REAL_APPT), readBytes(REAL_DO), "Oct 2026.xlsx", catalog));

  describe("building blocks", () => {
    test("rapidfuzz scorers give the same doubles", () => {
      for (const [a, b, r, sort, set, score] of units.name_scores as [string, string, number, number, number, number][]) {
        expect(ratio(a, b), `ratio ${a} | ${b}`).toBe(r);
        expect(tokenSortRatio(a, b), `token_sort ${a} | ${b}`).toBe(sort);
        expect(tokenSetRatio(a, b), `token_set ${a} | ${b}`).toBe(set);
        expect(nameScore([a], [b]), `name_score ${a} | ${b}`).toBe(score);
      }
    });

    test("typo correction", () => {
      for (const [tok, corrected, fuzzy] of units.correct_tokens as [string, string, boolean][]) {
        expect(catalog.correctToken(tok), tok).toEqual([corrected, fuzzy]);
      }
    });

    test("catalog", () => {
      const c = ref.catalog as Obj;
      expect(Array.from(catalog.aliases)).toEqual(c.aliases);
      expect(catalog.vocab).toEqual(c.vocab);
      expect(catalog.maxAliasTokens).toBe(c.max_alias_tokens);
      expect(Object.fromEntries(catalog.productIndex)).toEqual(c.product_index);
      expect(catalog.describeForPrompt()).toBe(c.describe_for_prompt);
      expect(
        Array.from(catalog.treatments.values()).map((t) => ({
          code: t.code, name: t.name, category: t.category, requires_do: t.requiresDo, product_codes: t.productCodes,
          related_product_codes: t.relatedProductCodes, active: t.active, notes: t.notes,
        })),
      ).toEqual(c.treatments);
      for (const [text, norm] of units.norm_alias as [string, string][]) expect(normAlias(text), text).toBe(norm);
      for (const [text, code] of units.resolve_code as [string, string | null][]) expect(catalog.resolveCode(text), text).toBe(code);
    });

    test("names", () => {
      for (const [name, key, variants] of units.name_keys as [string, string, string[]][]) {
        expect(nameKey(name), name).toBe(key);
        expect(nameVariants(name), name).toEqual(variants);
      }
      for (const [value, masked] of units.mask_id as [string, string][]) expect(maskId(value)).toBe(masked);
    });

    test("times", () => {
      for (const [text, expected] of units.parse_time as [string, string | null][]) expect(parseTime(text), text).toBe(expected);
    });

    test("dates and periods", () => {
      for (const [expr, today, single, period, apptPeriod] of units.dates as [string, string, Json, Json, Json][]) {
        expect(parseDateExpr(expr, today), `date "${expr}" @ ${today}`).toEqual(single);
        expect(parsePeriod(expr, today), `period "${expr}" @ ${today}`).toEqual(period);
        expect(parseApptPeriod(expr, today), `appt period "${expr}" @ ${today}`).toEqual(apptPeriod);
      }
      for (const [d, full, short, dayMon, wdDayMon, dayMonth, wd] of units.fmt_date as [string, string, string, string, string, string, number][]) {
        expect(fmtDate(d)).toBe(full);
        expect(fmtDate(d, false)).toBe(short);
        expect(strftime(d, "%d %b")).toBe(dayMon);
        expect(strftime(d, "%a %d %b")).toBe(wdDayMon);
        expect(strftime(d, "%d-%m")).toBe(dayMonth);
        expect(weekday(d)).toBe(wd);
      }
    });

    test("treatment standardisation", () => {
      for (const [text, extra, expected] of units.normalize as [string, string | null, Obj][]) {
        const res = catalog.normalize(text, extra);
        expect({ items: res.items.map(itemRef), notes: res.notes }, `${text} | ${extra}`).toEqual(expected);
      }
      for (const [remarks, expected] of units.remark_items as [string, Json][]) {
        expect(catalog.extractRemarkItems(remarks).map(itemRef), remarks).toEqual(expected);
      }
    });

    test("document refs and member codes", () => {
      for (const [text, home, plain, members, stripped] of units.doc_refs as [string, string[], string[], string[], string][]) {
        expect(findDocRefs(text, DEFAULT_SETTINGS.homeDocPrefixes)).toEqual(home);
        expect(findDocRefs(text)).toEqual(plain);
        expect(findMemberCodes(text)).toEqual(members);
        expect(stripDocRefs(text)).toBe(stripped);
      }
    });

    test("blocks, name lines, rooms and doctors", () => {
      for (const [text, expected] of units.blocks as [string, Json][]) expect(blockFields(text), text).toEqual(expected);
      for (const [line, e] of units.name_lines as [string, Obj][]) {
        const got = parseNameLine(line, catalog);
        expect(
          { name: got.name, alt_names: got.altNames, agent: got.agent, tags: got.tags, refs: got.refs, members: got.members, trailing_treatment: got.trailingTreatment },
          line,
        ).toEqual(e);
      }
      for (const [text, expected] of units.parse_room as [string, [string, string, string | null]][]) {
        const r = parseRoom(text);
        expect([r.room, r.staff, r.status], JSON.stringify(text)).toEqual(expected);
      }
      for (const [text, expected] of units.canonical_doctor as [string, string | null][]) {
        expect(canonicalDoctor(text, DEFAULT_SETTINGS), text).toBe(expected);
      }
      for (const [remarks, treatment, expected] of units.infer_attending as [string, string, string | null][]) {
        expect(inferAttending(remarks, treatment, DEFAULT_SETTINGS), remarks).toBe(expected);
      }
    });

    test("sheet names and file names", () => {
      for (const [title, y, m, expected] of units.sheet_dates as [string, number, number, string | null][]) {
        expect(sheetDate(title, y, m), `${title} ${y}-${m}`).toBe(expected);
      }
      for (const [file, expected] of units.ym_from_filename as [string, Json][]) expect(ymFromFilename(file), file).toEqual(expected);
      for (const [titles, hint, today, expected] of units.infer_year_month as [string[], number | null, string, Json][]) {
        expect(inferYearMonth(titles, hint, today)).toEqual(expected);
      }
    });
  });

  describe("reading the workbooks", () => {
    test.each([["appt", REAL_APPT], ["do", REAL_DO]])("%s: every cell as openpyxl reads it", async (key, file) => {
      const expected = (ref.raw_cells as Obj)[key] as Obj[];
      const sheets = await loadWorkbook(readBytes(file));
      expect(sheets.map((s) => [s.title, s.state])).toEqual(expected.map((s) => [s.title, s.state]));
      sheets.forEach((s, i) => {
        const cells: Json[][] = [];
        s.rows.forEach((row, r) =>
          row.forEach((v: Cell, c) => {
            if (v === null) return;
            const kind = typeof v === "string" ? "str" : typeof v === "number" ? (Number.isInteger(v) ? "int" : "float") : typeof v === "boolean" ? "bool" : "datetime";
            cells.push([r, c, kind, pyStr(v)]);
          }),
        );
        expect(cells, s.title).toEqual(expected[i].cells);
      });
    });

    test("appointment workbook", async () => {
      const { appointments } = await load();
      const e = ref.appt_import as Obj;
      expect(appointments.year).toBe(e.year);
      expect(appointments.month).toBe(e.month);
      expect(appointments.dates).toEqual(e.dates);
      expect(appointments.notes).toEqual(e.notes);
      expect(appointments.warnings).toEqual(e.warnings);
      const expected = e.appointments as Obj[];
      expect(appointments.appointments.length).toBe(expected.length);
      appointments.appointments.forEach((p, i) => expect(apptRef(p), `appointment ${i + 1}: ${p.sheetRef}`).toEqual(expected[i]));
    });

    test("DO listing", async () => {
      const { listing } = await load();
      const e = ref.do_listing as Obj;
      expect({
        header_row: listing.headerRow, title: listing.title, doc_count: listing.docCount, date_min: listing.dateMin,
        date_max: listing.dateMax, warnings: listing.warnings,
        lines: listing.lines.map((ln) => ({
          doc_no: ln.docNo, member_code: ln.memberCode, customer_name: ln.customerName, customer_key: ln.customerKey,
          trxn_date: ln.trxnDate, product_code: ln.productCode, product_name: ln.productName, qty_delivered: ln.qtyDelivered,
          qty_left: ln.qtyLeft, foc_delivered: ln.focDelivered, foc_left: ln.focLeft, delivery_status: ln.deliveryStatus,
          do_no: ln.doNo, line_key: ln.lineKey, row: ln.row,
        })),
      }).toEqual(e);
    });

    test("recon inputs are built like the bot's database rows", async () => {
      const f = await load();
      const e = ref.inputs as Obj;
      const { appts, items, lines } = f.inputs();
      expect(
        appts.map((a) => ({
          id: a.id, appt_date: a.apptDate, customer_name: a.customerName, keys: a.keys, time_start: a.timeStart,
          member_code: a.memberCode, doctor: a.doctor, list_doctor: a.listDoctor, room: a.room, agent: a.agent, tags: a.tags,
          doc_refs: a.docRefs, status: a.status, remarks: a.remarks, treatment_text: a.treatmentText,
          package_text: a.packageText, needs_review: a.needsReview, review_notes: a.reviewNotes, source: a.source,
          sheet_ref: a.sheetRef,
        })),
      ).toEqual(e.appts);
      expect(
        items.map((it) => ({
          id: it.id, appt_id: it.appt.id, code: it.code, raw: it.raw, session_no: it.sessionNo,
          session_total: it.sessionTotal, from_remarks: it.fromRemarks,
        })),
      ).toEqual(e.items);
      expect(
        lines.map((ln) => ({
          id: ln.id, line_key: ln.lineKey, doc_no: ln.docNo, member_code: ln.memberCode, customer_name: ln.customerName,
          keys: ln.keys, trxn_date: ln.trxnDate, product_code: ln.productCode, product_name: ln.productName,
          delivered: ln.delivered, pending: ln.pending, delivery_status: ln.deliveryStatus, do_no: ln.doNo,
        })),
      ).toEqual(e.lines);
      expect(f.coverage().intervals).toEqual((e.coverage as Obj).intervals);
      const keys = e.source_keys as Obj;
      f.appointments.appointments.forEach((p, i) => expect(p.sourceKey).toBe(keys[String(i + 1)]));
    });
  });

  describe("reconciliation", () => {
    const scenarios = ((ref.scenarios ?? []) as Obj[]).map((s) => [s.name as string, s] as const);

    test.each(scenarios)("%s", async (_name, s) => {
      const f = await load();
      const over = settingsFrom(s.settings as Obj);
      const settings = makeSettings(over);
      const coverage: Coverage = { intervals: (s.coverage as Obj).intervals as [string, string][], lastUploadAt: null, lastUploadFile: null };
      const resolutions = (s.resolutions as Obj[]).map((r) =>
        makeResolution({
          target: r.target as Resolution["target"], resolution: r.resolution as string,
          appointmentId: r.appointment_id as number | null, treatmentCode: r.treatment_code as string | null,
          doLineKey: r.do_line_key as string | null, note: r.note as string,
        }),
      );
      const statuses = Object.fromEntries(Object.entries(s.statuses as Obj).map(([k, v]) => [Number(k), v as string]));
      const res = f.recon({ settings: over, resolutions, statuses, coverage, window: [s.start as string, s.end as string] });
      const got = resultRef(res, catalog, settings);
      for (const key of Object.keys(got)) expect(got[key], key).toEqual(s[key]);
      // Python dicts keep insertion order; so must the counts.
      expect(Object.keys(got.counts as Obj)).toEqual(Object.keys(s.counts as Obj));

      // The summary's numbers, checked against the text the bot would send.
      const sum = summarize(res, catalog);
      const text = s.summary_text as string;
      expect(text).toContain(`❌ No DO: <b>${sum.noDo}</b>`);
      expect(text).toContain(`⚠️ Not tally: <b>${sum.notTally}</b>`);
      expect(text).toContain(`📄 DO but no appointment: <b>${sum.doOnly}</b>`);
      expect(text).toContain(`✅ Tally: ${sum.tally}`);
      const bits = sum.notCheckedBreakdown.map((b) => `${b.label} ${b.count}`).join(", ");
      expect(text).toContain(`➖ Not checked: ${sum.notChecked}` + (bits ? ` (${bits})` : ""));
      // classifyItem is what flatRows uses row by row.
      for (const x of flatRows(res, catalog)) if (x.item) expect(classifyItem(x.item, catalog)).toEqual([x.result, x.remark]);
    });

    test("October headline numbers", async () => {
      const f = await load();
      const sum = summarize(f.recon(), f.catalog);
      expect({ toCheck: sum.toCheck, noDo: sum.noDo, notTally: sum.notTally, doOnly: sum.doOnly, tally: sum.tally, notChecked: sum.notChecked }).toEqual({
        toCheck: 120, noDo: 41, notTally: 31, doOnly: 48, tally: 53, notChecked: 191,
      });
    });

    test("running it twice gives the same result and leaves the inputs alone", async () => {
      const f = await load();
      const inputs = f.inputs();
      const before = JSON.stringify(inputs.lines);
      const a = f.recon();
      const b = f.recon();
      expect(JSON.stringify(a.items.map((r) => [r.item.id, r.status, r.reason]))).toBe(JSON.stringify(b.items.map((r) => [r.item.id, r.status, r.reason])));
      expect(JSON.stringify(inputs.lines)).toBe(before);
    });
  });

  describe("Excel output", () => {
    test("recon workbook: three flat sheets with the reference rows", async () => {
      const f = await load();
      const res = f.recon();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load((await buildReconWorkbook(res, f.catalog)) as unknown as ExcelJS.Buffer);
      expect(wb.worksheets.map((ws) => ws.name)).toEqual([...RECON_SHEETS]);
      const expected = (ref.scenarios as Obj[])[0].recon_rows as { [sheet: string]: Json[][] };
      const iso = (v: ExcelJS.CellValue) => (v instanceof Date ? v.toISOString().slice(0, 10) : v);
      for (const ws of wb.worksheets) {
        const rows = expected[ws.name];
        expect(ws.getCell(1, 2).value).toBe("APPOINTMENT");
        expect(ws.getCell(1, 9).value).toBe("DO LISTING");
        expect(ws.getCell(1, 8).isMerged && ws.getCell(1, 17).isMerged).toBe(true);
        expect(RECON_HEADERS.map((_, i) => ws.getCell(2, i + 1).value)).toEqual(RECON_HEADERS);
        expect(ws.getCell(2, DO_NO_COL).value).toBe("DO No.");
        expect(ws.rowCount).toBe(2 + rows.length);
        expect(ws.views[0]).toMatchObject({ state: "frozen", xSplit: 1, ySplit: 2 });
        // An empty cell and an empty string are the same thing to a reader.
        const blank = (v: unknown) => (v === "" || v === undefined ? null : v);
        rows.forEach((row, r) => {
          // The reference row is the bot's 17 columns; the sheet has "DO No." between them, empty for this listing.
          const got = row.map((_, c) => blank(iso(ws.getCell(3 + r, sheetCol(c)).value)));
          expect(got, `${ws.name} row ${r + 3}`).toEqual(row.map(blank));
          expect(blank(ws.getCell(3 + r, DO_NO_COL).value)).toBeNull();
          expect(ws.getCell(3 + r, 1).font?.bold).toBe(true);
        });
      }
      const check = wb.getWorksheet("To check") as ExcelJS.Worksheet;
      const results = new Set(expected["To check"].map((r) => r[0]));
      expect([...results].sort()).toEqual([DO_ONLY, NO_DO, NOT_TALLY].sort());
      expect(check.getCell(3, 2).numFmt).toBe("DD-MM-YYYY");
    });

    test("appointments workbook masks NRICs", async () => {
      const f = await load();
      const rows: AppointmentExportRow[] = f.appointments.appointments.slice(0, 25).map((p, i) => ({
        id: i + 1, apptDate: p.apptDate as string, timeStart: p.timeStart, timeText: p.timeText, doctor: p.doctor,
        listDoctor: p.listDoctor, room: p.room, roomStaff: p.roomStaff, customerName: p.customerName, nric: p.nric,
        memberCode: p.memberCode, tags: p.tags, agent: p.agent,
        items: p.items.map((it) => ({ treatmentCode: it.code, rawText: it.raw })), treatmentText: p.treatmentText,
        docRefs: p.docRefs, remarks: p.remarks, status: p.status, needsReview: p.needsReview, sheetRef: p.sheetRef,
        source: p.source, createdVia: "xlsx",
      }));
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load((await buildAppointmentsWorkbook(rows, f.catalog)) as unknown as ExcelJS.Buffer);
      const ws = wb.worksheets[0];
      expect(ws.name).toBe("Appointments");
      expect(APPOINTMENT_HEADERS.map((_, i) => ws.getCell(1, i + 1).value)).toEqual(APPOINTMENT_HEADERS);
      expect(ws.rowCount).toBe(1 + rows.length);
      rows.forEach((a, r) => {
        expect(ws.getCell(2 + r, 8).value).toBe(a.customerName);
        const shown = String(ws.getCell(2 + r, 9).value ?? "");
        expect(shown).toBe(maskId(a.nric));
        if (a.nric.length > 4) expect(shown).not.toBe(a.nric);
      });
    });
  });
});

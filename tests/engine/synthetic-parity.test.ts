/**
 * Parity with the Telegram bot's Python engine on synthetic data (committed, no patient data).
 *
 * `scripts/parity/dump_synthetic.py` generates the fixtures in tests/engine/fixtures with the bot's own code:
 * an appointment workbook and a DO listing full of awkward cases, a few thousand unit cases, and 60 random
 * recon scenarios (resolutions, grace periods, packages, shared DO numbers, duplicates, other outlets ...).
 * Every one of them must come out of the TypeScript port exactly as it came out of Python.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, test } from "vitest";

import {
  actionItems,
  blockFields,
  buildReconInputs,
  byDoctor,
  byTreatment,
  canonicalDoctor,
  Catalog,
  counts,
  DEFAULT_SETTINGS,
  findDocRefs,
  findMemberCodes,
  flatRows,
  fmtDate,
  importSheets,
  inferAttending,
  inferYearMonth,
  isHomeRef,
  loadWorkbook,
  makeRAppt,
  makeResolution,
  makeRItem,
  makeRLine,
  makeSettings,
  maskId,
  mergeCoverage,
  nameKey,
  nameScore,
  nameVariants,
  normAlias,
  NRIC_RE,
  parseAnyDate,
  parseApptPeriod,
  parseBlock,
  parseDateExpr,
  parseDoSheets,
  parseNameLine,
  parsePeriod,
  parseRoom,
  parseTime,
  ratio,
  reconRowValues,
  reviewItems,
  reviewLines,
  runRecon,
  sheetDate,
  strftime,
  stripDocRefs,
  summarize,
  tokenSetRatio,
  tokenSortRatio,
  waitingItems,
  weekday,
  ymFromFilename,
  type Cell,
  type Coverage,
  type EngineSettings,
  type ItemMatch,
  type ParsedAppt,
  type ReconResult,
  type Resolution,
  type SheetData,
} from "@/lib/engine";
import { pyStr } from "@/lib/engine/xlsx";

import { botRow } from "./helpers";

type Json = null | string | number | boolean | Json[] | { [key: string]: Json };
type Obj = { [key: string]: Json };

const FIXTURES = path.join(__dirname, "fixtures");
const ref = JSON.parse(readFileSync(path.join(FIXTURES, "synthetic-reference.json"), "utf-8")) as Obj;
const units = ref.units as { [key: string]: Json[][] } & { catalog: Obj };
const catalog = Catalog.fromCsv(readFileSync(path.join(FIXTURES, "treatments.csv"), "utf-8"));
const bytes = (name: string) => new Uint8Array(readFileSync(path.join(FIXTURES, name)));

const itemRef = (i: ItemMatch): Obj => ({
  code: i.code, raw: i.raw, session_no: i.sessionNo, session_total: i.sessionTotal, note: i.note, fuzzy: i.fuzzy,
  from_remarks: i.fromRemarks,
});

const apptRef = (p: ParsedAppt): Obj => ({
  appt_date: p.apptDate, time_text: p.timeText, time_start: p.timeStart, customer_name: p.customerName,
  alt_names: p.altNames, nric: p.nric, member_code: p.memberCode, doctor: p.doctor, list_doctor: p.listDoctor,
  room: p.room, room_staff: p.roomStaff, agent: p.agent, tags: p.tags, doc_refs: p.docRefs,
  package_text: p.packageText, treatment_text: p.treatmentText, remarks: p.remarks, status: p.status,
  items: p.items.map(itemRef), needs_review: p.needsReview, review_notes: p.reviewNotes, raw_text: p.rawText,
  source: p.source, source_key: p.sourceKey, sheet_ref: p.sheetRef,
});

const resolutionRef = (r: Resolution | null): Json =>
  r && {
    target: r.target, resolution: r.resolution, appointment_id: r.appointmentId, treatment_code: r.treatmentCode,
    do_line_key: r.doLineKey, note: r.note,
  };

const SETTING_NAMES: Record<string, keyof EngineSettings> = {
  do_grace_days: "doGraceDays", public_holidays: "publicHolidays", business_weekdays: "businessWeekdays",
  name_strict: "nameStrict", name_fuzzy: "nameFuzzy", match_late_days: "matchLateDays",
  match_early_days_single: "matchEarlyDaysSingle", match_early_days_package: "matchEarlyDaysPackage",
  duplicate_window_days: "duplicateWindowDays", out_of_scope_tags: "outOfScopeTags",
  other_outlet_keywords: "otherOutletKeywords", home_doc_prefixes: "homeDocPrefixes",
  treatment_product_prefixes: "treatmentProductPrefixes",
};

function settingsFrom(over: Obj): EngineSettings {
  const out: Record<string, Json> = {};
  for (const [k, v] of Object.entries(over)) {
    if (!SETTING_NAMES[k]) throw new Error(`unmapped setting ${k}`);
    out[SETTING_NAMES[k]] = v;
  }
  return makeSettings(out as Partial<EngineSettings>);
}

/** A recon result in the compact shape the reference uses. */
function resultRef(res: ReconResult, settings: EngineSettings): Obj {
  const rows = flatRows(res, catalog);
  return {
    items: res.items.map((r) => [
      r.item.id, r.status, r.reason, r.line ? r.line.lineKey : null, r.lagDays, r.score, r.hints, r.dueDate,
      r.suggestion ? r.suggestion.lineKey : null, resolutionRef(r.resolution),
    ]),
    lines: res.lines.map((lr) => [lr.line.lineKey, lr.status, lr.units, lr.kind, lr.reason, resolutionRef(lr.resolution)]),
    appts: res.appts.map((a) => a.id),
    counts: counts(res),
    by_doctor: byDoctor(res, settings) as unknown as Json,
    by_treatment: byTreatment(res, catalog) as unknown as Json,
    action_items: actionItems(res).map((r) => r.item.id),
    waiting_items: waitingItems(res).map((r) => r.item.id),
    review_items: reviewItems(res).map((r) => r.item.id),
    review_lines: reviewLines(res).map((lr) => [lr.line.lineKey, lr.status]),
    flat_rows: rows.map((x) => [x.result, x.remark, x.day, x.item ? x.item.item.id : null, x.line ? x.line.lineKey : null]),
  };
}

/** The summary's numbers, checked against the text the bot would send. */
function expectSummary(res: ReconResult, text: string): void {
  const sum = summarize(res, catalog);
  const bits = sum.notCheckedBreakdown.map((b) => `${b.label} ${b.count}`).join(", ");
  for (const line of [
    `❌ No DO: <b>${sum.noDo}</b>`, `⚠️ Not tally: <b>${sum.notTally}</b>`, `📄 DO but no appointment: <b>${sum.doOnly}</b>`,
    `✅ Tally: ${sum.tally}`, `➖ Not checked: ${sum.notChecked}` + (bits ? ` (${bits})` : ""),
  ]) {
    expect(text).toContain(line);
  }
  expect(text.includes("No DO listing uploaded yet")).toBe(!sum.hasCoverage);
}

function expectResult(res: ReconResult, settings: EngineSettings, expected: Obj): void {
  const got = resultRef(res, settings);
  // The per-doctor / per-treatment breakdowns are only stored for some scenarios.
  for (const key of Object.keys(got)) if (key in expected) expect(got[key], key).toEqual(expected[key]);
  expect(Object.keys(got.counts as Obj), "order of counts").toEqual(Object.keys(expected.counts as Obj));
  expectSummary(res, expected.summary_text as string);
}

function cellsOf(sheets: SheetData[]): Json {
  return sheets.map((s) => {
    const cells: Json[][] = [];
    s.rows.forEach((row, r) =>
      row.forEach((v: Cell, c) => {
        if (v === null) return;
        const kind = typeof v === "string" ? "str" : typeof v === "number" ? (Number.isInteger(v) ? "int" : "float") : typeof v === "boolean" ? "bool" : "datetime";
        cells.push([r, c, kind, pyStr(v)]);
      }),
    );
    return { title: s.title, state: s.state, cells };
  });
}

describe("building blocks", () => {
  test("rapidfuzz scorers give the same doubles", () => {
    for (const [a, b, r, sort, set, score] of units.name_scores as [string, string, number, number, number, number][]) {
      expect(ratio(a, b), `ratio ${a} | ${b}`).toBe(r);
      expect(tokenSortRatio(a, b), `token_sort ${a} | ${b}`).toBe(sort);
      expect(tokenSetRatio(a, b), `token_set ${a} | ${b}`).toBe(set);
      expect(nameScore([a], [b]), `name_score ${a} | ${b}`).toBe(score);
    }
    for (const [ka, kb, score] of units.name_scores_multi as [string[], string[], number][]) expect(nameScore(ka, kb)).toBe(score);
  });

  test("typo correction", () => {
    for (const [tok, corrected, fuzzy] of units.correct_tokens as [string, string, boolean][]) {
      expect(catalog.correctToken(tok), tok).toEqual([corrected, fuzzy]);
    }
  });

  test("names", () => {
    for (const [name, key, variants, withAlts] of units.name_keys as [string, string, string[], string[]][]) {
      expect(nameKey(name), JSON.stringify(name)).toBe(key);
      expect(nameVariants(name), JSON.stringify(name)).toEqual(variants);
      expect(withAlts.slice(0, variants.length)).toEqual(variants);
    }
    for (const [value, masked] of units.mask_id as [string, string][]) expect(maskId(value)).toBe(masked);
    for (const [text, found] of units.nric as [string, string[]][]) expect(NRIC_RE.finditer(text).map((m) => m[0]), text).toEqual(found);
  });

  test("times", () => {
    for (const [text, expected] of units.parse_time as [string, string | null][]) expect(parseTime(text), JSON.stringify(text)).toBe(expected);
  });

  test("dates and periods", () => {
    for (const [expr, today, single, period, apptPeriod] of units.dates as [string, string, Json, Json, Json][]) {
      expect(parseDateExpr(expr, today), `date "${expr}" @ ${today}`).toEqual(single);
      expect(parsePeriod(expr, today), `period "${expr}" @ ${today}`).toEqual(period);
      expect(parseApptPeriod(expr, today), `appt period "${expr}" @ ${today}`).toEqual(apptPeriod);
    }
    for (const [d, full, short, dayMon, wdDayMon, dayMonth, wd] of units.fmt_date as [string, string, string, string, string, string, number][]) {
      expect([fmtDate(d), fmtDate(d, false), strftime(d, "%d %b"), strftime(d, "%a %d %b"), strftime(d, "%d-%m"), weekday(d)]).toEqual([
        full, short, dayMon, wdDayMon, dayMonth, wd,
      ]);
    }
    for (const [value, expected] of units.parse_any_date as [string, string | null][]) expect(parseAnyDate(value), value).toBe(expected);
  });

  test("document refs and member codes", () => {
    for (const [text, home, plain, members, stripped, isHome] of units.doc_refs as [string, string[], string[], string[], string, boolean[]][]) {
      expect(findDocRefs(text, DEFAULT_SETTINGS.homeDocPrefixes), text).toEqual(home);
      expect(findDocRefs(text), text).toEqual(plain);
      expect(findMemberCodes(text), text).toEqual(members);
      expect(stripDocRefs(text), text).toBe(stripped);
      expect(plain.map((r) => isHomeRef(r, DEFAULT_SETTINGS.homeDocPrefixes))).toEqual(isHome);
    }
  });

  test("catalog", () => {
    const c = units.catalog;
    expect(Array.from(catalog.aliases)).toEqual(c.aliases);
    expect(catalog.vocab).toEqual(c.vocab);
    expect(catalog.maxAliasTokens).toBe(c.max_alias_tokens);
    expect(Object.fromEntries(catalog.productIndex)).toEqual(c.product_index);
    expect(catalog.describeForPrompt()).toBe(c.describe_for_prompt);
    for (const [product, code] of c.treatment_for_product as [string | null, string | null][]) expect(catalog.treatmentForProduct(product)).toBe(code);
    for (const [text, norm] of units.norm_alias as [string, string][]) expect(normAlias(text), text).toBe(norm);
    for (const [text, code] of units.resolve_code as [string, string | null][]) expect(catalog.resolveCode(text), text).toBe(code);
  });

  test("treatment standardisation", () => {
    for (const [text, extra, expected] of units.normalize as [string, string | null, Obj][]) {
      const res = catalog.normalize(text, extra);
      expect({ items: res.items.map(itemRef), notes: res.notes }, `${JSON.stringify(text)} | ${extra}`).toEqual(expected);
    }
    for (const [remarks, plain, withExisting] of units.remark_items as [string, Json, Json][]) {
      expect(catalog.extractRemarkItems(remarks).map(itemRef), remarks).toEqual(plain);
      expect(catalog.extractRemarkItems(remarks, ["NAD", "AO"]).map(itemRef), remarks).toEqual(withExisting);
    }
  });

  test("rooms, doctors and name lines", () => {
    for (const [text, expected] of units.parse_room as [string, [string, string, string | null]][]) {
      const r = parseRoom(text);
      expect([r.room, r.staff, r.status], JSON.stringify(text)).toEqual(expected);
    }
    for (const [text, expected] of units.canonical_doctor as [string, string | null][]) expect(canonicalDoctor(text, DEFAULT_SETTINGS), text).toBe(expected);
    for (const [remarks, treatment, expected] of units.infer_attending as [string, string, string | null][]) {
      expect(inferAttending(remarks, treatment, DEFAULT_SETTINGS), remarks).toBe(expected);
    }
    const lineRef = (g: ReturnType<typeof parseNameLine>): Obj => ({
      name: g.name, alt_names: g.altNames, agent: g.agent, tags: g.tags, refs: g.refs, members: g.members,
      trailing_treatment: g.trailingTreatment,
    });
    for (const [line, withCatalog, without] of units.name_lines as [string, Obj, Obj][]) {
      expect(lineRef(parseNameLine(line, catalog)), JSON.stringify(line)).toEqual(withCatalog);
      expect(lineRef(parseNameLine(line)), JSON.stringify(line)).toEqual(without);
    }
  });

  test("appointment blocks", () => {
    for (const [text, expected] of units.blocks as [string, Json][]) expect(blockFields(text), JSON.stringify(text)).toEqual(expected);
    for (const [text, listDoctor, expected] of units.parse_block as [string, string | null, Obj | null][]) {
      const p = parseBlock(text, catalog, DEFAULT_SETTINGS, listDoctor, "2027-03-01");
      expect(p && apptRef(p), JSON.stringify(text)).toEqual(expected);
    }
  });

  test("sheet names and file names", () => {
    for (const [title, y, m, expected] of units.sheet_dates as [string, number, number, string | null][]) {
      expect(sheetDate(title, y, m), `${JSON.stringify(title)} ${y}-${m}`).toBe(expected);
    }
    for (const [file, expected] of units.ym_from_filename as [string, Json][]) expect(ymFromFilename(file), file).toEqual(expected);
    for (const [titles, hint, today, expected] of units.infer_year_month as [string[], number | null, string, Json][]) {
      expect(inferYearMonth(titles, hint, today), `${titles.join(",")} ${hint} ${today}`).toEqual(expected);
    }
  });
});

describe("workbooks", () => {
  test("appointment workbook: cells, then every way of dating it", async () => {
    const sheets = await loadWorkbook(bytes("synthetic-appointments.xlsx"));
    const w = ref.workbook as Obj;
    expect(cellsOf(sheets)).toEqual(w.cells);
    for (const imp of w.imports as Obj[]) {
      const got = importSheets(sheets, catalog, DEFAULT_SETTINGS, {
        filename: imp.filename as string,
        year: imp.year_arg as number | null,
        month: imp.month_arg as number | null,
        today: (imp.today as string | null) ?? "2027-03-01",
      });
      const label = `${imp.filename} ${imp.year_arg ?? ""} ${imp.today ?? ""}`;
      expect([got.year, got.month, got.dates, got.notes, got.warnings], label).toEqual([imp.year, imp.month, imp.dates, imp.notes, imp.warnings]);
      const stored = "same_appointments_as" in imp ? (w.imports as Obj[])[imp.same_appointments_as as number] : imp;
      const expected = stored.appointments as Obj[];
      expect(got.appointments.length, label).toBe(expected.length);
      got.appointments.forEach((p, i) => expect(apptRef(p), `${label}: ${p.sheetRef}`).toEqual(expected[i]));
    }
  });

  test("DO listing", async () => {
    const sheets = await loadWorkbook(bytes("synthetic-do-listing.xlsx"));
    const e = ref.do_listing as Obj;
    expect(cellsOf(sheets)).toEqual(e.cells);
    const d = parseDoSheets(sheets);
    expect([d.headerRow, d.title, d.docCount, d.dateMin, d.dateMax, d.warnings]).toEqual([
      e.header_row, e.title, e.doc_count, e.date_min, e.date_max, e.warnings,
    ]);
    expect(
      d.lines.map((ln) => ({
        doc_no: ln.docNo, member_code: ln.memberCode, customer_name: ln.customerName, customer_key: ln.customerKey,
        trxn_date: ln.trxnDate, product_code: ln.productCode, product_name: ln.productName, qty_delivered: ln.qtyDelivered,
        qty_left: ln.qtyLeft, foc_delivered: ln.focDelivered, foc_left: ln.focLeft, delivery_status: ln.deliveryStatus,
        do_no: ln.doNo, line_key: ln.lineKey, row: ln.row,
      })),
    ).toEqual(e.lines);
  });

  test("workbook + listing through the recon, as the bot's services would run it", async () => {
    const appts = importSheets(await loadWorkbook(bytes("synthetic-appointments.xlsx")), catalog, DEFAULT_SETTINGS, { filename: "Mar 2027 synthetic.xlsx" });
    const listing = parseDoSheets(await loadWorkbook(bytes("synthetic-do-listing.xlsx")));
    const pipeline = ref.pipeline as Obj;
    const coverage = mergeCoverage([[listing.dateMin as string, listing.dateMax as string]]);
    expect(coverage.intervals).toEqual(pipeline.coverage);
    for (const s of pipeline.scenarios as Obj[]) {
      const settings = settingsFrom(s.settings as Obj);
      const { items, lines } = buildReconInputs(appts.appointments, listing.lines);
      const res = runRecon({ items, lines, resolutions: [], catalog, settings, start: s.start as string, end: s.end as string, coverage, now: "t" });
      expectResult(res, settings, s);
      // The reference rows are the bot's 17 columns: compare without this report's "DO No." column.
      if (s.recon_rows) expect(flatRows(res, catalog).map((x) => botRow(reconRowValues(x, catalog))), s.name as string).toEqual(s.recon_rows);
    }
  });
});

describe("reconciliation: random scenarios", () => {
  const scenarios = (ref.recon as Obj[]).map((s, i) => [i + 1, s] as const);

  test.each(scenarios)("scenario %i", (_n, s) => {
    const settings = settingsFrom(s.settings as Obj);
    type ApptRow = [number, string, string, string[], string[], string | null, string, string, string, string[], string[], string, string, string];
    const appts = new Map(
      (s.in_appts as ApptRow[]).map(([id, apptDate, customerName, altNames, keys, timeStart, memberCode, doctor, agent, tags, docRefs, status, remarks, packageText]) => {
        const a = makeRAppt({ id, apptDate, customerName, altNames, timeStart, memberCode, doctor, agent, tags, docRefs, status, remarks, packageText });
        expect(a.keys, customerName).toEqual(keys);
        return [id, a];
      }),
    );
    const items = (s.in_items as [number, number, string | null, string, number | null, number | null][]).map(
      ([id, apptId, code, raw, sessionNo, sessionTotal]) => makeRItem({ id, appt: appts.get(apptId)!, code, raw, sessionNo, sessionTotal }),
    );
    type LineRow = [number, string, string, string, string, string, string | null, string | null, number, number, string];
    const lines = (s.in_lines as LineRow[]).map(
      ([id, lineKey, docNo, memberCode, customerName, trxnDate, productCode, productName, delivered, pending, deliveryStatus]) =>
        makeRLine({ id, lineKey, docNo, memberCode, customerName, trxnDate, productCode, productName, delivered, pending, deliveryStatus }),
    );
    const resolutions = (s.resolutions as Obj[]).map((r) =>
      makeResolution({
        target: r.target as Resolution["target"], resolution: r.resolution as string,
        appointmentId: r.appointment_id as number | null, treatmentCode: r.treatment_code as string | null,
        doLineKey: r.do_line_key as string | null, note: r.note as string,
      }),
    );
    const coverage: Coverage = { intervals: s.coverage as [string, string][], lastUploadAt: null, lastUploadFile: null };
    const res = runRecon({ items, lines, resolutions, catalog, settings, start: s.start as string, end: s.end as string, coverage, now: "t" });
    expectResult(res, settings, s);
  });
});

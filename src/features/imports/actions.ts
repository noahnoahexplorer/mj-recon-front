"use server";

import { createHash } from "node:crypto";

import { refresh } from "next/cache";

import { maskIdsInText } from "@/features/appointments/save";
import { can } from "@/features/auth/permissions";
import { getSessionUser } from "@/features/auth/session";
import { getCatalog, getEngineSettings } from "@/features/reference/engine";
import { endFromTimeText } from "@/features/rooms/occupancy";
import { todayIso } from "@/lib/dates";
import {
  importSheets,
  loadWorkbook,
  looksLikeAppointmentSheets,
  looksLikeDoSheets,
  maskId,
  nameKey,
  normAlias,
  parseCatalogCsv,
  parseDoSheets,
  type ParsedAppt,
  type SheetData,
} from "@/lib/engine";
import { describeError } from "@/lib/supabase/errors";
import { createClient, type ServerClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/utils";
import type { CatalogImportResult, DoImportResult, ImportResult, SheetImportResult } from "./types";

const MAX_BYTES = 15 * 1024 * 1024;
const SIGNED_OUT = "Your session has ended. Please sign in again.";
const UNKNOWN_FILE =
  "I couldn't recognise this file. I accept the DO listing export, the MJ appointment sheet (one tab per day) and a treatment master.";

type Kind = "do" | "appointments" | "catalog" | "unknown";

function sha256(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

function cellText(value: unknown): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

/** A treatment master has "code" and "name" in its first row. */
function looksLikeCatalog(sheets: SheetData[]): boolean {
  const first = sheets[0]?.rows[0] ?? [];
  const heads = new Set(first.map((c) => cellText(c).toLowerCase()));
  return heads.has("code") && heads.has("name");
}

function sniff(sheets: SheetData[]): Kind {
  if (looksLikeDoSheets(sheets)) return "do";
  if (looksLikeAppointmentSheets(sheets)) return "appointments";
  if (looksLikeCatalog(sheets)) return "catalog";
  return "unknown";
}

/**
 * One entry point for every upload, like sending a file to the bot: the file is recognised by its
 * content (DO listing, appointment sheet or treatment master), checked against the caller's role
 * and imported. The file itself is not stored; only its rows are.
 */
export async function importFileAction(formData: FormData): Promise<ActionResult<ImportResult>> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Choose a file first.");
  if (file.size > MAX_BYTES) return fail("That file is too large (max 15 MB).");
  const name = file.name || "upload.xlsx";
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (!["xlsx", "xlsm", "csv"].includes(ext)) {
    return fail("Please send an Excel file (.xlsx). If it's .xls, open it and Save As .xlsx first.");
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const supabase = await createClient();

  try {
    if (ext === "csv") {
      const text = new TextDecoder("utf-8").decode(bytes);
      const head = text.slice(0, 500).toLowerCase();
      if (!(head.includes("code") && head.includes("name"))) return fail(UNKNOWN_FILE);
      if (!can(user, "admin")) return fail("Only an admin can update the treatment catalog.");
      return await importCatalog(supabase, name, catalogRowsFromCsv(text));
    }

    let sheets: SheetData[];
    try {
      sheets = await loadWorkbook(bytes);
    } catch {
      return fail("That file could not be opened as an Excel workbook. Save it again as .xlsx and retry.");
    }
    const kind = sniff(sheets);
    if (kind === "do") {
      if (!can(user, "upload_do")) return fail("Only CS or an admin can upload the DO listing.");
      return await importDoListing(supabase, name, bytes, sheets);
    }
    if (kind === "appointments") {
      if (!can(user, "import_appt")) return fail("Only MJ staff or an admin can import the appointment sheet.");
      return await importAppointmentSheet(supabase, name, sheets, String(formData.get("month") ?? ""));
    }
    if (kind === "catalog") {
      if (!can(user, "admin")) return fail("Only an admin can update the treatment catalog.");
      return await importCatalog(supabase, name, catalogRowsFromSheet(sheets[0]));
    }
    return fail(UNKNOWN_FILE);
  } catch (error) {
    console.error("[import]", error);
    return fail("Something went wrong while reading that file. Nothing was imported.");
  }
}

/* ------------------------------------------------------------------ DO listing */

async function importDoListing(
  supabase: ServerClient,
  filename: string,
  bytes: Uint8Array,
  sheets: SheetData[],
): Promise<ActionResult<DoImportResult>> {
  const listing = parseDoSheets(sheets);
  if (listing.lines.length === 0 || !listing.dateMin || !listing.dateMax) {
    return fail(`Couldn't read that DO listing. ${listing.warnings.slice(0, 3).join("; ")}`.trim());
  }
  const lines = listing.lines.map((ln) => ({
    line_key: ln.lineKey,
    doc_no: ln.docNo,
    member_code: ln.memberCode,
    customer_name: ln.customerName,
    customer_key: ln.customerKey,
    trxn_date: ln.trxnDate,
    product_code: ln.productCode ?? "",
    product_name: ln.productName ?? "",
    qty_delivered: ln.qtyDelivered,
    qty_left: ln.qtyLeft,
    foc_delivered: ln.focDelivered,
    foc_left: ln.focLeft,
    delivery_status: ln.deliveryStatus,
    do_no: ln.doNo,
  }));
  const { data, error } = await supabase.rpc("import_do_listing", {
    p_filename: filename,
    p_sha256: sha256(bytes),
    p_lines: lines as never,
    p_warnings: listing.warnings.slice(0, 20),
  });
  if (error) return fail(describeError(error, "import_do_listing"));
  const counts = (data ?? {}) as { inserted?: number; updated?: number; removed?: number };
  const statuses: Record<string, number> = {};
  for (const ln of listing.lines) {
    const key = ln.deliveryStatus || "(blank)";
    statuses[key] = (statuses[key] ?? 0) + 1;
  }
  refresh();
  return ok({
    kind: "do",
    filename,
    lines: listing.lines.length,
    docs: listing.docCount,
    dateMin: listing.dateMin,
    dateMax: listing.dateMax,
    inserted: counts.inserted ?? 0,
    updated: counts.updated ?? 0,
    removed: counts.removed ?? 0,
    statuses,
    warnings: listing.warnings.slice(0, 5),
  });
}

/* ------------------------------------------------------------------ appointment sheet */

type StoredItem = {
  treatment_code: string | null;
  raw_text: string;
  session_no: number | null;
  session_total: number | null;
};

type StoredRow = Record<string, unknown> & {
  id: number;
  source_key: string | null;
  appt_date: string;
  status: string;
  status_source: string;
  deleted_at: string | null;
  nric_sha256: string;
  items: StoredItem[];
};

/** A parsed sheet entry -> the JSON the database stores. NRIC-looking text in raw_text is masked. */
function parsedToRow(p: ParsedAppt) {
  return {
    appt_date: p.apptDate,
    time_text: p.timeText,
    time_start: p.timeStart,
    // "1-2pm" in the sheet: until when the room is taken.
    time_end: endFromTimeText(p.timeText, p.timeStart),
    customer_name: p.customerName,
    customer_key: nameKey(p.customerName),
    alt_names: p.altNames,
    nric: p.nric,
    nric_masked: maskId(p.nric),
    member_code: p.memberCode,
    doctor: p.doctor,
    list_doctor: p.listDoctor || p.doctor,
    room: p.room,
    room_staff: p.roomStaff,
    agent: p.agent,
    tags: p.tags,
    doc_refs: p.docRefs,
    package_text: p.packageText,
    treatment_text: p.treatmentText,
    remarks: p.remarks,
    needs_review: p.needsReview,
    review_notes: p.reviewNotes,
    raw_text: maskIdsInText(p.rawText),
    sheet_ref: p.sheetRef,
  };
}

const same = (a: unknown, b: unknown) => {
  if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
  if (typeof a === "boolean" || typeof b === "boolean") return Boolean(a) === Boolean(b);
  return String(a ?? "") === String(b ?? "");
};

/**
 * Import (or re-import) the MJ appointment workbook. Entries are matched to earlier imports by
 * their source key, so sending the same sheet again updates what changed and never duplicates:
 *  - new entry                -> inserted
 *  - same entry, changed cell -> updated (a status set in this app wins unless the sheet now says
 *                                postponed / cancelled / no-show itself)
 *  - entry gone from a day that is in the workbook -> removed (soft delete)
 */
async function importAppointmentSheet(
  supabase: ServerClient,
  filename: string,
  sheets: SheetData[],
  monthHint: string,
): Promise<ActionResult<SheetImportResult>> {
  const [catalog, settings] = await Promise.all([getCatalog(), getEngineSettings()]);
  const hint = /^(\d{4})-(\d{2})$/.exec(monthHint.trim());
  const res = importSheets(sheets, catalog, settings, {
    filename,
    year: hint ? Number(hint[1]) : null,
    month: hint ? Number(hint[2]) : null,
    today: todayIso(),
  });
  if (res.appointments.length === 0) {
    const why = res.warnings.slice(0, 3).join("; ");
    return fail(
      `No appointments found in that workbook. ${why} Tip: name the file with its month, e.g. “Oct 2026.xlsx”.`.replace(
        "  ",
        " ",
      ),
    );
  }

  const dates = [...new Set(res.dates)].sort();
  const dateSet = new Set(dates);
  const keys = res.appointments.map((p) => p.sourceKey).filter(Boolean);
  const existingRes = await supabase.rpc("sheet_import_existing", { p_dates: dates, p_keys: keys });
  if (existingRes.error) return fail(describeError(existingRes.error, "sheet_import_existing"));
  const existing = (existingRes.data ?? []) as unknown as StoredRow[];
  const byKey = new Map(existing.filter((r) => r.source_key).map((r) => [r.source_key as string, r]));

  const inserts: Record<string, unknown>[] = [];
  const updates: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  let unchanged = 0;

  for (const p of res.appointments) {
    seen.add(p.sourceKey);
    const vals = parsedToRow(p);
    const items = p.items.map((i) => ({
      treatment_code: i.code,
      raw_text: i.raw,
      session_no: i.sessionNo,
      session_total: i.sessionTotal,
      from_remarks: i.fromRemarks,
      note: i.note,
    }));
    const row = byKey.get(p.sourceKey);
    if (!row) {
      inserts.push({ ...vals, status: p.status, status_source: "sheet", source_key: p.sourceKey, items });
      continue;
    }
    const oldItems = row.items.map((i) => [i.treatment_code, i.raw_text, i.session_no, i.session_total]);
    const newItems = items.map((i) => [i.treatment_code, i.raw_text, i.session_no, i.session_total]);
    const itemsChanged = JSON.stringify(oldItems) !== JSON.stringify(newItems);
    // A status set in the app wins, unless the sheet now explicitly says it did not happen.
    const status = row.status_source === "app" ? (p.status !== "scheduled" ? p.status : row.status) : p.status;
    const { nric, ...comparable } = vals;
    const fieldsChanged =
      Object.entries(comparable).some(([k, v]) => !same(row[k], v)) || sha256(new TextEncoder().encode(nric)) !== row.nric_sha256;
    if (!fieldsChanged && !itemsChanged && status === row.status && !row.deleted_at) {
      unchanged += 1;
      continue;
    }
    updates.push({
      ...vals,
      id: row.id,
      status,
      ...(status !== row.status ? { status_source: "sheet" } : {}),
      ...(itemsChanged ? { items } : {}),
    });
  }

  // Entries that disappeared from a day that is in this workbook.
  const removed = existing
    .filter((r) => dateSet.has(r.appt_date) && r.source_key && !seen.has(r.source_key) && !r.deleted_at)
    .map((r) => r.id);

  const review = res.appointments.filter((p) => p.needsReview).length;
  const { data, error } = await supabase.rpc("apply_sheet_import", {
    p_filename: filename,
    p_inserts: inserts as never,
    p_updates: updates as never,
    p_removed: removed,
    p_summary: {
      total: res.appointments.length,
      unchanged,
      review,
      dates: [dates[0], dates[dates.length - 1]],
    } as never,
  });
  if (error) return fail(describeError(error, "apply_sheet_import"));
  const counts = (data ?? {}) as { inserted?: number; updated?: number; removed?: number };
  refresh();
  return ok({
    kind: "appointments",
    filename,
    total: res.appointments.length,
    days: dates.length,
    dateMin: dates[0],
    dateMax: dates[dates.length - 1],
    inserted: counts.inserted ?? inserts.length,
    updated: counts.updated ?? updates.length,
    unchanged,
    removed: counts.removed ?? removed.length,
    review,
    warnings: res.warnings.slice(0, 5),
  });
}

/* ------------------------------------------------------------------ treatment master */

type CatalogRow = {
  code: string;
  name: string;
  category: string;
  requires_do: boolean;
  product_codes: string[];
  related_product_codes: string[];
  notes: string;
  aliases: string[];
};

const splitList = (value: string) =>
  value
    .replaceAll("|", ";")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);

function toCatalogRow(get: (key: string) => string): CatalogRow | null {
  const code = get("code").toUpperCase();
  const name = get("name");
  if (!code || !name) return null;
  const aliases = [...new Set(splitList(get("aliases")).map((a) => normAlias(a)).filter(Boolean))];
  return {
    code,
    name,
    category: get("category"),
    requires_do: ["1", "true", "yes", "y", "1.0"].includes((get("requires_do") || "1").toLowerCase()),
    product_codes: splitList(get("product_codes")).map((p) => p.toUpperCase()),
    related_product_codes: splitList(get("related_product_codes")).map((p) => p.toUpperCase()),
    notes: get("notes"),
    aliases,
  };
}

function catalogRowsFromSheet(sheet: SheetData | undefined): CatalogRow[] {
  if (!sheet || sheet.rows.length === 0) return [];
  const headers = sheet.rows[0].map((h) => cellText(h).toLowerCase());
  const out: CatalogRow[] = [];
  for (const r of sheet.rows.slice(1)) {
    if (!r.some((v) => v !== null && cellText(v) !== "")) continue;
    const row = toCatalogRow((key) => {
      const i = headers.indexOf(key);
      return i >= 0 ? cellText(r[i]) : "";
    });
    if (row) out.push(row);
  }
  return out;
}

function catalogRowsFromCsv(text: string): CatalogRow[] {
  const { treatments, aliases } = parseCatalogCsv(text);
  const byCode = new Map<string, string[]>();
  for (const [alias, code] of aliases) {
    const key = normAlias(alias);
    if (!key) continue;
    const list = byCode.get(code);
    if (list) list.push(key);
    else byCode.set(code, [key]);
  }
  return [...treatments.values()].map((t) => ({
    code: t.code,
    name: t.name,
    category: t.category,
    requires_do: t.requiresDo,
    product_codes: t.productCodes,
    related_product_codes: t.relatedProductCodes,
    notes: t.notes,
    aliases: [...new Set(byCode.get(t.code) ?? [])],
  }));
}

async function importCatalog(
  supabase: ServerClient,
  filename: string,
  rows: CatalogRow[],
): Promise<ActionResult<CatalogImportResult>> {
  if (rows.length === 0) return fail("That treatment master has no rows with a code and a name.");
  const { data, error } = await supabase.rpc("import_catalog", { p_rows: rows as never, p_filename: filename });
  if (error) return fail(describeError(error, "import_catalog"));
  const counts = (data ?? {}) as { added?: number; updated?: number; aliases?: number };
  refresh();
  return ok({
    kind: "catalog",
    filename,
    added: counts.added ?? 0,
    updated: counts.updated ?? 0,
    aliases: counts.aliases ?? 0,
  });
}

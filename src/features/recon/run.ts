import "server-only";

import { listAppointments } from "@/features/appointments/queries";
import { getCatalog, getEngineSettings } from "@/features/reference/engine";
import type { IsoDate } from "@/lib/dates";
import {
  flatRows,
  makeRAppt,
  makeResolution,
  makeRItem,
  makeRLine,
  mergeCoverage,
  reconInputWindow,
  runRecon,
  statusLabel,
  summarize,
  treatmentLabel,
  type Catalog,
  type EngineSettings,
  type FlatRow,
  type ReconResult,
  type ReconSummary,
  type RItem,
  type RLine,
} from "@/lib/engine";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { RESOLUTION_LABEL } from "./decisions";
import type { ReconData, ReconLineSide, ReconResultKind, ReconRow, UploadInfo } from "./types";

type LineRow = {
  id: number;
  line_key: string;
  doc_no: string;
  member_code: string;
  customer_name: string;
  trxn_date: string;
  product_code: string;
  product_name: string;
  qty_delivered: number;
  qty_left: number;
  foc_delivered: number;
  foc_left: number;
  delivery_status: string;
  do_no: string | null;
};

type ResolutionRow = {
  target: string;
  resolution: string;
  appointment_id: number | null;
  treatment_code: string;
  do_line_key: string | null;
  note: string;
  resolved_by: string | null;
  resolved_at: string;
};

type UploadRow = {
  id: number;
  filename: string;
  uploaded_at: string;
  uploaded_by: string | null;
  line_count: number;
  date_min: string | null;
  date_max: string | null;
};

export type ReconRun = {
  result: ReconResult;
  rows: FlatRow[];
  summary: ReconSummary;
  catalog: Catalog;
  settings: EngineSettings;
  uploads: UploadRow[];
  names: Map<string, string>;
};

/**
 * Run the appointment <-> DO reconciliation for [from, to] on what is stored right now.
 * Nothing is cached or saved: the same data always gives the same result, and a decision or a
 * new upload shows up on the next run. Reads go through the caller's session (row-level security).
 */
export async function runReconFor(from: IsoDate, to: IsoDate): Promise<ReconRun> {
  const supabase = await createClient();
  const [catalog, settings] = await Promise.all([getCatalog(), getEngineSettings()]);
  const win = reconInputWindow(from, to, settings);

  const [appts, lineRows, resolutionRows, uploadsRes] = await Promise.all([
    listAppointments(win.apptFrom, win.apptTo, supabase),
    fetchAll<LineRow>((a, b) =>
      supabase
        .from("do_lines")
        .select(
          "id, line_key, doc_no, member_code, customer_name, trxn_date, product_code, product_name, qty_delivered, qty_left, foc_delivered, foc_left, delivery_status, do_no",
        )
        .gte("trxn_date", win.lineFrom)
        .lte("trxn_date", win.lineTo)
        // Same order the bot read them in (by date, then insertion): it decides the order of the report.
        .order("trxn_date")
        .order("id")
        .range(a, b),
    ),
    fetchAll<ResolutionRow>((a, b) =>
      supabase
        .from("resolutions")
        .select("target, resolution, appointment_id, treatment_code, do_line_key, note, resolved_by, resolved_at")
        .eq("active", true)
        .order("id")
        .range(a, b),
    ),
    supabase
      .from("do_uploads")
      .select("id, filename, uploaded_at, uploaded_by, line_count, date_min, date_max")
      .order("id", { ascending: false })
      .limit(500),
  ]);
  if (uploadsRes.error) throw new Error(uploadsRes.error.message);
  const uploads = uploadsRes.data ?? [];

  // Appointments and their treatments, as the engine reads them. Items go in id order (tie-breaks).
  const items: RItem[] = [];
  for (const a of appts) {
    const appt = makeRAppt({
      id: a.id,
      apptDate: a.date,
      customerName: a.customerName,
      altNames: a.altNames,
      timeStart: a.timeStart,
      memberCode: a.memberCode,
      doctor: a.doctor ?? "",
      listDoctor: a.listDoctor ?? "",
      room: a.room,
      agent: a.agent,
      tags: a.tags,
      docRefs: a.docRefs,
      status: a.status,
      remarks: a.remarks,
      treatmentText: a.treatmentText,
      packageText: a.packageText,
      needsReview: a.needsReview,
      reviewNotes: a.reviewNotes.join("; "),
      source: a.source,
      sheetRef: a.sheetRef,
    });
    for (const it of a.items) {
      items.push(
        makeRItem({
          id: it.id,
          appt,
          code: it.code,
          raw: it.raw,
          sessionNo: it.sessionNo,
          sessionTotal: it.sessionTotal,
          fromRemarks: it.fromRemarks,
        }),
      );
    }
  }
  items.sort((x, y) => x.id - y.id);

  const lines: RLine[] = lineRows.map((r) =>
    makeRLine({
      id: r.id,
      lineKey: r.line_key,
      docNo: r.doc_no,
      memberCode: r.member_code,
      customerName: r.customer_name,
      trxnDate: r.trxn_date,
      productCode: r.product_code || null,
      productName: r.product_name || null,
      qtyDelivered: Number(r.qty_delivered) || 0,
      qtyLeft: Number(r.qty_left) || 0,
      focDelivered: Number(r.foc_delivered) || 0,
      focLeft: Number(r.foc_left) || 0,
      deliveryStatus: r.delivery_status,
      doNo: r.do_no,
    }),
  );

  const resolutions = resolutionRows.map((r) =>
    makeResolution({
      target: r.target === "do_line" ? "do_line" : "item",
      resolution: r.resolution,
      appointmentId: r.appointment_id,
      treatmentCode: r.treatment_code,
      doLineKey: r.do_line_key,
      note: r.note,
      resolvedBy: r.resolved_by,
      resolvedAt: r.resolved_at,
    }),
  );

  // Which dates the uploaded listings cover (touching ranges merge).
  const ranges = uploads
    .filter((u) => u.date_min && u.date_max)
    .map((u) => [u.date_min as string, u.date_max as string] as [string, string]);
  const last = uploads[0];
  const coverage = mergeCoverage(ranges, last?.uploaded_at ?? null, last?.filename ?? null);

  const result = runRecon({ items, lines, resolutions, catalog, settings, start: from, end: to, coverage });
  const rows = flatRows(result, catalog);
  const summary = summarize(result, catalog, rows);

  // Names of the people behind uploads and decisions.
  const ids = new Set<string>();
  for (const u of uploads.slice(0, 20)) if (u.uploaded_by) ids.add(u.uploaded_by);
  for (const r of resolutionRows) if (r.resolved_by) ids.add(r.resolved_by);
  const names = new Map<string, string>();
  if (ids.size) {
    const { data } = await supabase.from("profiles").select("id, full_name, email").in("id", [...ids]);
    for (const p of data ?? []) names.set(p.id, p.full_name || p.email);
  }

  return { result, rows, summary, catalog, settings, uploads, names };
}

function lineSide(ln: RLine): ReconLineSide {
  return {
    lineKey: ln.lineKey,
    doNo: ln.doNo ?? "",
    docNo: ln.docNo,
    memberCode: ln.memberCode,
    name: ln.customerName,
    trxnDate: ln.trxnDate,
    productCode: ln.productCode ?? "",
    productName: ln.productName ?? "",
    delivered: ln.delivered,
    pending: ln.pending,
    deliveryStatus: ln.deliveryStatus,
  };
}

export function toReconRow(x: FlatRow, run: Pick<ReconRun, "catalog" | "names">): ReconRow {
  const r = x.item;
  if (r) {
    const a = r.item.appt;
    const res = r.resolution;
    return {
      key: `i${r.item.id}`,
      result: x.result as ReconResultKind,
      remark: x.remark,
      status: r.status,
      statusLabel: statusLabel(r.status).replace(/^\P{L}+/u, ""),
      day: x.day,
      appt: {
        id: a.id,
        date: a.apptDate,
        time: a.timeStart,
        customer: a.customerName,
        doctor: a.doctor,
        treatment: treatmentLabel(r, run.catalog),
        code: r.item.code,
        docRefs: a.docRefs,
        tags: a.tags,
        status: a.status,
      },
      line: x.line ? lineSide(x.line) : null,
      hints: r.hints,
      resolution: res
        ? {
            kind: res.resolution,
            label: RESOLUTION_LABEL[res.resolution] ?? res.resolution,
            note: res.note,
            by: res.resolvedBy ? (run.names.get(res.resolvedBy) ?? "Unknown") : "",
            at: res.resolvedAt,
          }
        : null,
      candidate: ["SUGGESTED", "MATCHED_FUZZY", "MATCHED_SUBST"].includes(r.status) && x.line !== null,
    };
  }
  const ln = x.line as RLine;
  return {
    key: `l${ln.lineKey}`,
    result: x.result as ReconResultKind,
    remark: x.remark,
    status: "DO_NO_APPT",
    statusLabel: "Treatment DO without appointment",
    day: x.day,
    appt: null,
    line: lineSide(ln),
    hints: [],
    resolution: null,
    candidate: false,
  };
}

/** Everything the Reconciliation screen shows for a period. */
export async function loadReconData(from: IsoDate, to: IsoDate): Promise<ReconData> {
  const run = await runReconFor(from, to);
  const { summary } = run;
  const uploads: UploadInfo[] = run.uploads.slice(0, 12).map((u) => ({
    id: u.id,
    filename: u.filename,
    uploadedAt: u.uploaded_at,
    by: u.uploaded_by ? (run.names.get(u.uploaded_by) ?? "Unknown") : "",
    lineCount: u.line_count,
    dateMin: u.date_min,
    dateMax: u.date_max,
  }));
  return {
    from,
    to,
    hasListing: summary.hasCoverage,
    coverage: summary.coverage,
    partlyUncovered: summary.notCheckedBreakdown.some((b) => b.status === "NOT_COVERED"),
    counts: {
      noDo: summary.noDo,
      notTally: summary.notTally,
      doOnly: summary.doOnly,
      tally: summary.tally,
      notChecked: summary.notChecked,
      toCheck: summary.toCheck,
    },
    notCheckedBreakdown: summary.notCheckedBreakdown.map((b) => ({ label: b.label, count: b.count })),
    rows: run.rows.map((x) => toReconRow(x, run)),
    uploads,
    outOfScopeTags: run.settings.outOfScopeTags,
  };
}

/** The date range of the most recent DO listing: what "run the recon" means with no dates given. */
export async function lastListingRange(): Promise<{ from: IsoDate; to: IsoDate } | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("do_uploads")
    .select("date_min, date_max")
    .not("date_min", "is", null)
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.date_min && data.date_max ? { from: data.date_min, to: data.date_max } : null;
}

/**
 * Building recon inputs from parsed data, the way the bot's services layer does it from its database rows.
 * Use these when the source is a `ParsedAppt` / `DoLine`; build `RAppt` / `RItem` / `RLine` with the `make*`
 * helpers in recon.ts when the source is a database row.
 */
import type { ParsedAppt } from "./appt-parser";
import type { DoLine } from "./do-parser";
import { makeRAppt, makeRItem, makeRLine, type RAppt, type RItem, type RLine } from "./recon";

/** A stored appointment as the recon needs it. `id` is the appointment number. */
export function rApptFromParsed(p: ParsedAppt, id: number): RAppt {
  if (p.apptDate === null) throw new Error("Appointment date is required");
  return makeRAppt({
    id,
    apptDate: p.apptDate,
    customerName: p.customerName,
    altNames: p.altNames,
    timeStart: p.timeStart,
    memberCode: p.memberCode || "",
    doctor: p.doctor || "",
    listDoctor: p.listDoctor || p.doctor || "",
    room: p.room || "",
    agent: p.agent || "",
    tags: p.tags.filter((t) => t),
    docRefs: [...p.docRefs],
    status: p.status,
    remarks: p.remarks || "",
    treatmentText: p.treatmentText || "",
    packageText: p.packageText || "",
    needsReview: p.needsReview,
    reviewNotes: p.reviewNotes.join("; "),
    source: p.source,
    sheetRef: p.sheetRef || "",
  });
}

/** The treatment items of an appointment, numbered from `firstItemId`. */
export function rItemsFromParsed(p: ParsedAppt, appt: RAppt, firstItemId: number): RItem[] {
  return p.items.map((it, i) =>
    makeRItem({
      id: firstItemId + i,
      appt,
      code: it.code,
      raw: it.raw || "",
      sessionNo: it.sessionNo,
      sessionTotal: it.sessionTotal,
      fromRemarks: it.fromRemarks,
    }),
  );
}

/** A DO listing line as the recon needs it: delivered = qty + FOC delivered, pending = qty + FOC left (rounded). */
export function rLineFromDoLine(ln: DoLine, id: number): RLine {
  return makeRLine({
    id,
    lineKey: ln.lineKey,
    docNo: ln.docNo,
    memberCode: ln.memberCode || "",
    customerName: ln.customerName || "",
    trxnDate: ln.trxnDate,
    productCode: ln.productCode,
    productName: ln.productName,
    qtyDelivered: ln.qtyDelivered,
    qtyLeft: ln.qtyLeft,
    focDelivered: ln.focDelivered,
    focLeft: ln.focLeft,
    deliveryStatus: ln.deliveryStatus || "",
    doNo: ln.doNo,
  });
}

/**
 * Number parsed appointments and DO lines 1..N in order (a fresh database would do the same) and return them
 * in the order the bot loads them: items by id, DO lines by date then id.
 */
export function buildReconInputs(
  appointments: ParsedAppt[],
  doLines: DoLine[],
): { appts: RAppt[]; items: RItem[]; lines: RLine[] } {
  const appts: RAppt[] = [];
  const items: RItem[] = [];
  appointments.forEach((p, i) => {
    const a = rApptFromParsed(p, i + 1);
    appts.push(a);
    items.push(...rItemsFromParsed(p, a, items.length + 1));
  });
  const lines = doLines.map((ln, i) => rLineFromDoLine(ln, i + 1));
  return { appts, items, lines: sortLinesForRecon(lines) };
}

/**
 * The order the bot hands its DO lines to the recon: by date, then id. Matching does not depend on the order;
 * it decides how the unlinked lines are listed in the result (and, in a rare tie, the order of the hints).
 */
export function sortLinesForRecon(lines: RLine[]): RLine[] {
  return [...lines].sort((x, y) => (x.trxnDate < y.trxnDate ? -1 : x.trxnDate > y.trxnDate ? 1 : x.id - y.id));
}

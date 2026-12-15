import { listAppointments } from "@/features/appointments/queries";
import { getSessionUser } from "@/features/auth/session";
import { getCatalog } from "@/features/reference/engine";
import { diffDays, isIsoDate } from "@/lib/dates";
import { buildAppointmentsWorkbook, type AppointmentExportRow } from "@/lib/engine";

/** Every appointment of a period as one Excel sheet. NRIC numbers are masked. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Please sign in.", { status: 401 });

  const url = new URL(request.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if (!isIsoDate(from) || !isIsoDate(to) || from > to || diffDays(to, from) > 366) {
    return new Response("Give a valid period of at most one year: ?from=YYYY-MM-DD&to=YYYY-MM-DD", { status: 400 });
  }

  const [appointments, catalog] = await Promise.all([listAppointments(from, to), getCatalog()]);
  const rows: AppointmentExportRow[] = appointments.map((a) => ({
    id: a.id,
    apptDate: a.date,
    timeStart: a.timeStart,
    timeText: a.timeText,
    doctor: a.doctor,
    listDoctor: a.listDoctor,
    room: a.room,
    roomStaff: a.roomStaff,
    customerName: a.customerName,
    // Only the masked form ever leaves the database for this role.
    nric: a.nricMasked,
    memberCode: a.memberCode,
    tags: a.tags,
    agent: a.agent,
    items: a.items.map((i) => ({ treatmentCode: i.code, rawText: i.raw })),
    treatmentText: a.treatmentText,
    docRefs: a.docRefs,
    remarks: a.remarks,
    status: a.status,
    needsReview: a.needsReview,
    sheetRef: a.sheetRef,
    source: a.source,
    createdVia: a.createdVia,
  }));
  const bytes = await buildAppointmentsWorkbook(rows, catalog);
  const name = `appointments_${from.replaceAll("-", "")}_${to.replaceAll("-", "")}.xlsx`;
  return new Response(Buffer.from(bytes), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "no-store",
    },
  });
}

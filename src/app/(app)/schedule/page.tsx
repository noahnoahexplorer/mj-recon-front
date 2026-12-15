import type { Metadata } from "next";
import { Suspense } from "react";

import { PageLoading } from "@/components/page-loading";
import { ScheduleMobile } from "@/features/appointments/components/schedule-mobile";
import { ScheduleView } from "@/features/appointments/components/schedule-view";
import { countByDay, getAppointment, listAppointments } from "@/features/appointments/queries";
import { requireUser } from "@/features/auth/session";
import { getViewMode } from "@/features/view/mode";
import { addDays, endOfMonth, isIsoDate, startOfMonth, startOfWeek, todayIso } from "@/lib/dates";

export const metadata: Metadata = { title: "Schedule" };

export default function SchedulePage({ searchParams }: PageProps<"/schedule">) {
  return (
    <Suspense fallback={<PageLoading label="Loading the schedule" />}>
      <ScheduleData searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function ScheduleData({ searchParams }: Pick<PageProps<"/schedule">, "searchParams">) {
  await requireUser();
  const [sp, mode] = await Promise.all([searchParams, getViewMode()]);
  const today = todayIso();
  const rawDate = one(sp.date);
  const apptId = Number(one(sp.appt));
  const wantsAppt = Number.isInteger(apptId) && apptId > 0;
  let date = isIsoDate(rawDate) ? rawDate : today;
  // A link to an appointment without a date (from Activity or the recon) opens on its day.
  if (wantsAppt && !isIsoDate(rawDate)) {
    const target = await getAppointment(apptId);
    if (target) date = target.date;
  }
  const highlight = (one(sp.hl) ?? "")
    .split(".")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);

  // The phone shows one full day at a time, with the week to move around in.
  if (mode === "mobile") {
    const weekStart = startOfWeek(date);
    const [appointments, counts] = await Promise.all([
      listAppointments(date, date),
      countByDay(addDays(weekStart, -7), addDays(weekStart, 13)),
    ]);
    return (
      <ScheduleMobile
        key={date}
        date={date}
        by={one(sp.by) === "room" ? "room" : "time"}
        appointments={appointments}
        counts={counts}
        highlight={highlight}
        initialApptId={wantsAppt ? apptId : null}
      />
    );
  }

  const view = one(sp.view) === "week" ? "week" : "day";
  const wanted = one(sp.by);
  const by = wanted === "room" || wanted === "list" ? wanted : "doctor";
  const start = view === "week" ? startOfWeek(date) : date;
  const end = view === "week" ? addDays(start, 6) : date;
  const [appointments, counts] = await Promise.all([
    listAppointments(start, end),
    countByDay(addDays(startOfMonth(date), -7), addDays(endOfMonth(date), 7)),
  ]);

  return (
    <ScheduleView
      key={`${view}:${date}`}
      date={date}
      view={view}
      by={by}
      appointments={appointments}
      counts={counts}
      highlight={highlight}
      initialApptId={wantsAppt ? apptId : null}
    />
  );
}

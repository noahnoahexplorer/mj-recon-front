"use client";

import { ArrowUpRight, CalendarPlus } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";

import { Button } from "@/components/ui/button";
import { ApptRow } from "@/features/agent/components/cards";
import { useAgent } from "@/features/agent/context";
import { isInactive } from "@/features/appointments/status";
import type { Appointment } from "@/features/appointments/types";
import { can } from "@/features/auth/permissions";
import { useApp, useTreatmentName } from "@/features/reference/context";
import { friendlyName } from "@/lib/format";
import { plural } from "@/lib/utils";

/** Today, in time order, beside the agent: bookings saved in the chat show up here as they land. */
export function TodayCard({ appointments }: { appointments: Appointment[] }) {
  const agent = useAgent();
  const { user } = useApp();
  const nameOf = useTreatmentName();

  const rows = useMemo(
    () =>
      [...appointments].sort(
        (a, b) =>
          Number(isInactive(a.status)) - Number(isInactive(b.status)) ||
          (a.timeStart ?? "99:99").localeCompare(b.timeStart ?? "99:99") ||
          a.id - b.id,
      ),
    [appointments],
  );
  const done = appointments.filter((a) => a.status === "done").length;

  return (
    <section className="glass flex min-h-0 flex-col overflow-hidden rounded-[22px]" aria-label="Today">
      <header className="flex shrink-0 items-baseline gap-2 px-4 pb-2.5 pt-4">
        <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-ink">Today</h2>
        <span className="tnum text-[12.5px] text-ink-3">
          {plural(appointments.length, "appointment")}
          {done ? ` · ${done} done` : ""}
        </span>
        <Link
          href="/schedule"
          className="ml-auto inline-flex items-center gap-0.5 text-[12.5px] font-medium text-ink-2 hover:text-ink"
        >
          Schedule
          <ArrowUpRight className="size-3.5" />
        </Link>
      </header>

      {rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 px-6 pb-6 pt-3 text-center">
          <p className="text-[13.5px] leading-relaxed text-ink-3">Nothing is booked for today yet.</p>
          {can(user, "key") ? (
            <Button variant="secondary" size="sm" onClick={() => agent.newAppointment()}>
              <CalendarPlus />
              New appointment
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="min-h-0 divide-y divide-line/60 overflow-y-auto pb-1.5">
          {rows.map((a) => (
            <ApptRow
              key={a.id}
              full={a}
              appt={{
                id: a.id,
                date: a.date,
                time: a.timeStart,
                customer: a.customerName,
                doctor: a.listDoctor ?? a.doctor,
                status: a.status,
                treatments: a.items.map((i) => friendlyName(nameOf(i.code, i.raw))),
              }}
            />
          ))}
        </div>
      )}
    </section>
  );
}

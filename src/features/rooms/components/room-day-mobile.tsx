"use client";

import { ChevronDown, TriangleAlert, Users } from "lucide-react";
import { useMemo, useState } from "react";

import { useApptSheet } from "@/features/appointments/sheet-context";
import { useTreatmentsText } from "@/features/appointments/components/quick-controls";
import type { Appointment } from "@/features/appointments/types";
import { useApp } from "@/features/reference/context";
import { formatTime, type IsoDate } from "@/lib/dates";
import { cn, plural } from "@/lib/utils";
import { buildRoomDay, formatMinutes, formatSpan, roomNow } from "../occupancy";
import { AssignRoomButton, PaxLabel, RoomStrip, useNowMinutes } from "./room-choices";

/**
 * The rooms of one day on a phone: a card per room with its day as a thin bar and what it is doing
 * now. Tap a room for its bookings; bookings without a room wait at the bottom.
 */
export function RoomDayMobile({ date, appointments, canKey }: { date: IsoDate; appointments: Appointment[]; canKey: boolean }) {
  const { rooms, roomRules, today } = useApp();
  const sheet = useApptSheet();
  const treatmentsText = useTreatmentsText();
  const now = useNowMinutes(date === today);
  const [openRoom, setOpenRoom] = useState<number | null>(null);
  const day = useMemo(() => buildRoomDay(rooms, appointments, roomRules), [rooms, appointments, roomRules]);

  const free = now === null ? null : day.lanes.filter((l) => roomNow(l, now).state === "free").length;
  const clashes = day.lanes.filter((l) => l.clash || l.overPax).length;
  const treatments = (a: Appointment) => treatmentsText(a);

  if (rooms.length === 0) {
    return (
      <p className="px-2 py-10 text-center text-[13.5px] leading-relaxed text-ink-3">
        No rooms have been set up yet. An admin adds them under Settings.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="tnum px-1 text-[13px] text-ink-3" aria-live="polite">
        {free !== null ? (
          <>
            <span className="font-semibold text-ok-ink">{free} free now</span> · {day.lanes.length - free} in use
          </>
        ) : (
          plural(day.lanes.length, "room")
        )}
        {clashes ? <span className="font-semibold text-danger-ink"> · {clashes} to sort out</span> : null}
        {day.unassigned.length ? <span className="text-warn-ink"> · {day.unassigned.length} without a room</span> : null}
      </p>

      {day.lanes.map((lane) => {
        const state = now === null ? null : roomNow(lane, now);
        const bad = lane.clash || lane.overPax;
        const expanded = openRoom === lane.room.id;
        const people = lane.blocks.flatMap((b) => b.appts);
        const count = people.length + lane.untimed.length;
        const status = lane.clash
          ? "Two groups at once"
          : lane.overPax
            ? `More than ${lane.room.pax} pax`
            : state?.state === "busy"
              ? `In use until ${formatMinutes(state.until)} · ${state.block.appts[0].customerName}${state.block.appts.length > 1 ? ` + ${state.block.appts.length - 1}` : ""}`
              : state
                ? state.until === null
                  ? count
                    ? "Free for the rest of the day"
                    : "Free all day"
                  : `Free until ${formatMinutes(state.until)}`
                : count
                  ? plural(count, "booking")
                  : "Free all day";
        return (
          <section
            key={lane.room.id}
            className={cn(
              "overflow-hidden rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line),var(--shadow-xs)]",
              bad && "shadow-[0_0_0_1.5px_var(--color-danger),var(--shadow-xs)]",
            )}
          >
            <button
              type="button"
              aria-expanded={expanded}
              disabled={count === 0}
              onClick={() => setOpenRoom(expanded ? null : lane.room.id)}
              className="flex w-full flex-col gap-2 px-3.5 py-3 text-left active:bg-ink/[0.03]"
            >
              <span className="flex w-full items-center gap-2">
                <span className="shrink-0 text-[15.5px] font-semibold tracking-[-0.015em] text-ink">{lane.room.name}</span>
                <PaxLabel room={lane.room} className="text-[12.5px]" />
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate text-[13px]",
                    bad ? "font-medium text-danger-ink" : state?.state === "busy" ? "text-ink" : state ? "text-ok-ink" : "text-ink-3",
                  )}
                >
                  {bad ? <TriangleAlert className="mr-1 inline size-3.5 align-[-2px]" /> : null}
                  {status}
                </span>
                {count ? <ChevronDown className={cn("size-4 shrink-0 text-ink-4 transition-transform", expanded && "rotate-180")} /> : null}
              </span>
              <RoomStrip busy={lane.blocks} now={now} className="w-full" />
            </button>
            {expanded ? (
              <ul className="divide-y divide-line/70 border-t border-line">
                {lane.blocks.map((b) =>
                  b.appts.map((a) => (
                    <li key={a.id}>
                      <button type="button" onClick={() => sheet.open(a)} className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left active:bg-ink/[0.04]">
                        <span className={cn("tnum w-[104px] shrink-0 text-[12.5px] font-semibold", b.clash || b.overPax ? "text-danger-ink" : "text-ink")}>
                          {formatSpan(b.start, b.end)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 text-[14px] font-medium text-ink">
                            {b.appts.length > 1 ? <Users className="size-3.5 shrink-0 text-ink-3" /> : null}
                            <span className="truncate">{a.customerName}</span>
                          </span>
                          <span className="block truncate text-[12.5px] text-ink-3">{treatments(a) || "No treatment"}</span>
                        </span>
                      </button>
                    </li>
                  )),
                )}
                {lane.untimed.map((a) => (
                  <li key={a.id}>
                    <button type="button" onClick={() => sheet.open(a)} className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left active:bg-ink/[0.04]">
                      <span className="w-[104px] shrink-0 text-[12.5px] text-ink-3">No time set</span>
                      <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-ink">{a.customerName}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        );
      })}

      {day.unassigned.length ? (
        <section className="mt-1 rounded-[18px] bg-warn-soft/60 p-3 shadow-[0_0_0_1px_var(--color-warn-line)]">
          <h2 className="px-0.5 text-[14px] font-semibold text-ink">
            No room yet <span className="tnum font-normal text-warn-ink">· {plural(day.unassigned.length, "booking")}</span>
          </h2>
          <ul className="mt-2 flex flex-col gap-1.5">
            {day.unassigned.map((a) => (
              <li key={a.id} className="flex items-center gap-2 rounded-xl bg-surface py-1.5 pl-3 pr-1.5 shadow-xs">
                <button type="button" onClick={() => sheet.open(a)} className="min-w-0 flex-1 py-1 text-left">
                  <span className="flex items-baseline gap-2">
                    <span className="tnum shrink-0 text-[12.5px] font-semibold text-ink">{a.timeStart ? formatTime(a.timeStart) : "No time"}</span>
                    <span className="truncate text-[14px] font-medium text-ink">{a.customerName}</span>
                  </span>
                  <span className="block truncate text-[12.5px] text-ink-3">
                    {a.room ? `“${a.room}” is not in the room list` : treatments(a) || "No treatment"}
                  </span>
                </button>
                {canKey ? <AssignRoomButton appt={a} dayAppts={appointments} label="Room" /> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

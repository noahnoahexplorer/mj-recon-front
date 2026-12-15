"use client";

import { Plus } from "lucide-react";
import { Fragment, useMemo } from "react";

import { HueDot } from "@/components/ui/badge";
import { useApp } from "@/features/reference/context";
import { useNowMinutes } from "@/features/rooms/components/room-choices";
import { formatMinutes } from "@/features/rooms/occupancy";
import { formatDayShort, type IsoDate } from "@/lib/dates";
import { cn, plural } from "@/lib/utils";
import { byTime, startedCount } from "../day-layout";
import { STATUS_META } from "../status";
import type { Appointment, ApptStatus } from "../types";
import { DoneTick, RemarkCell, StatusMenu, timeLabel, useTreatmentsText } from "./quick-controls";
import { TagChip } from "./treatment-chip";

const COLS = "grid-cols-[44px_132px_minmax(150px,1.1fr)_minmax(160px,1.5fr)_118px_100px_128px_minmax(190px,1.6fr)]";

/**
 * The "Now" line as a row in a list: between the bookings that have started and those to come.
 * It has a height of its own, so it reads the same first in the list, last in it, or in between
 * (drawn on top of a border it was cut off at the edges of the card).
 */
export function NowRow({ now, className }: { now: number; className?: string }) {
  return (
    <div aria-hidden className={cn("flex h-7 items-center gap-2 pl-2.5", className)}>
      <span className="tnum shrink-0 whitespace-nowrap rounded-full bg-ink px-2 text-[10.5px] font-semibold leading-[18px] text-white">
        Now {formatMinutes(now)}
      </span>
      <span className="h-0.5 flex-1 bg-ink" />
    </div>
  );
}

/**
 * The day as a list: one thin row per booking in time order, with the same three things as the
 * timeline on the row itself. Tick it done, pick another status, type a remark.
 */
export function DayList({
  date,
  appointments,
  onOpen,
  onStatus,
  canStatus,
  canRemark,
  onNew,
  highlightIds,
  pending = false,
}: {
  date: IsoDate;
  appointments: Appointment[];
  onOpen: (id: number) => void;
  onStatus: (id: number, status: ApptStatus) => void;
  canStatus: boolean;
  canRemark: boolean;
  /** Start a new booking for this day: the list ends with a row for it, like a sheet's next empty row. */
  onNew?: () => void;
  highlightIds: ReadonlySet<number>;
  pending?: boolean;
}) {
  const { today, doctorByName, roomRules } = useApp();
  const treatmentsText = useTreatmentsText();
  const now = useNowMinutes(date === today);
  const rows = useMemo(() => [...appointments].sort(byTime), [appointments]);
  const started = now === null ? -1 : startedCount(rows, now);
  // Bookings below the Now line that are still open (the ones without a time sit there too).
  const toCome = now === null ? 0 : rows.slice(Math.max(started, 0)).filter((a) => a.status === "scheduled").length;
  const closing =
    now === null
      ? `${plural(rows.length, "appointment")} on ${formatDayShort(date)}`
      : toCome
        ? `${toCome} still to come today`
        : "Nothing more booked for today";

  return (
    <div className={cn("min-h-0 flex-1 overflow-auto px-6 pb-5 transition-opacity duration-200", pending && "opacity-55")}>
      <section
        aria-label="The day's appointments"
        className="min-w-[1040px] overflow-clip rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line),var(--shadow-md)]"
      >
        <div
          className={cn(
            "sticky top-0 z-20 grid h-9 items-center border-b border-line bg-subtle/95 pr-3 text-[11px] font-semibold uppercase tracking-wider text-ink-3 backdrop-blur",
            COLS,
          )}
        >
          <span className="text-center">Done</span>
          <span>Time</span>
          <span>Customer</span>
          <span>Treatment</span>
          <span>Doctor</span>
          <span>Room</span>
          <span>Status</span>
          <span className="pl-2">Remarks</span>
        </div>

        {now !== null && started === 0 ? <NowRow now={now} /> : null}
        {rows.map((a, i) => {
          const meta = STATUS_META[a.status];
          const column = a.listDoctor ?? a.doctor;
          const treatments = treatmentsText(a, ", ");
          return (
            <Fragment key={a.id}>
              <div
                className={cn(
                  "grid min-h-11 items-center pr-3 text-[13px]",
                  // A hairline between two bookings; not under the header or the Now line, which draw their own.
                  i > 0 && !(now !== null && started === i) && "border-t border-line/60",
                  COLS,
                  meta.inactive ? "bg-subtle/70 text-ink-3" : a.status === "done" ? "text-ink-2" : "text-ink",
                  highlightIds.has(a.id) && "animate-flash",
                )}
              >
                <span className="flex justify-center">
                  <DoneTick appt={a} size="lg" canStatus={canStatus} onStatus={onStatus} />
                </span>
                <span className={cn("tnum whitespace-nowrap", !meta.inactive && a.status !== "done" && "font-semibold")}>{timeLabel(a, roomRules)}</span>
                <button
                  type="button"
                  onClick={() => onOpen(a.id)}
                  title="Open the booking"
                  className="flex min-w-0 items-center gap-1.5 rounded-md py-1 pr-2 text-left hover:underline"
                >
                  <span className={cn("truncate font-semibold", a.status === "cancelled" && "line-through", !meta.inactive && "text-ink")}>
                    {a.customerName}
                  </span>
                  {a.tags.map((t) => (
                    <TagChip key={t} tag={t} />
                  ))}
                </button>
                <span className="truncate pr-3" title={treatments}>
                  {treatments || <span className="text-ink-4">None recorded</span>}
                </span>
                <span data-hue={column ? (doctorByName.get(column)?.color ?? "slate") : "slate"} className="flex min-w-0 items-center gap-1.5 pr-2">
                  {column ? <HueDot className="size-1.5" /> : null}
                  <span className="truncate">{column ?? "No doctor"}</span>
                </span>
                <span className={cn("truncate pr-2", !a.room && !meta.inactive && "text-warn-ink")}>{a.room || "No room yet"}</span>
                <span>
                  <StatusMenu appt={a} canStatus={canStatus} onStatus={onStatus} />
                </span>
                <span className="min-w-0">
                  <RemarkCell key={a.remarks} appt={a} canRemark={canRemark} />
                </span>
              </div>
              {now !== null && started === i + 1 ? <NowRow now={now} /> : null}
            </Fragment>
          );
        })}

        {/* The list always ends on purpose, however short it is: with the way to add the next booking, or a plain close. */}
        {onNew ? (
          <button
            type="button"
            onClick={onNew}
            className="flex h-11 w-full items-center gap-2.5 border-t border-line/60 pl-3.5 pr-3 text-left text-[13px] font-medium text-ink-3 transition-colors hover:bg-ink/[0.03] hover:text-ink"
          >
            <Plus className="size-4" />
            New appointment
            <span className="ml-auto font-normal text-ink-4">{closing}</span>
          </button>
        ) : (
          <p className="flex h-10 items-center border-t border-line/60 px-3.5 text-[12.5px] text-ink-4">{closing}</p>
        )}
      </section>
    </div>
  );
}

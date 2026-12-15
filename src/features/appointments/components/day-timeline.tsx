"use client";

import { CircleAlert } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { HueDot } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/menu";
import { useApp } from "@/features/reference/context";
import { useNowMinutes } from "@/features/rooms/components/room-choices";
import { formatMinutes, rangeWithNow } from "@/features/rooms/occupancy";
import { cn } from "@/lib/utils";
import { layoutDoctorDay, NO_DOCTOR, type DayBlock } from "../day-layout";
import { STATUS_META } from "../status";
import type { Appointment, ApptStatus } from "../types";
import { DoneTick, QuickPanel, timeLabel, useTreatmentsText } from "./quick-controls";

const HOUR = 64; // height of one hour, px
const GUTTER = 68; // width of the hours column, px

/**
 * The day by doctor, on a clock: a column per doctor list (like the sheet), the hours down the
 * side, each booking a block at its time, and a "Now" line across all of it. Tick a booking to
 * mark it done; click it for the other statuses and its remark.
 */
export function DayTimeline({
  date,
  appointments,
  onOpen,
  onStatus,
  canStatus,
  canRemark,
  highlightIds,
  pending = false,
}: {
  date: string;
  appointments: Appointment[];
  onOpen: (id: number) => void;
  onStatus: (id: number, status: ApptStatus) => void;
  canStatus: boolean;
  canRemark: boolean;
  highlightIds: ReadonlySet<number>;
  pending?: boolean;
}) {
  const { doctors, roomRules, today } = useApp();
  const now = useNowMinutes(date === today);
  const scroller = useRef<HTMLDivElement>(null);
  const day = useMemo(() => layoutDoctorDay(appointments, doctors, roomRules), [appointments, doctors, roomRules]);

  const range = rangeWithNow(day.start, day.end, now);
  const hours = Array.from({ length: Math.round((range.end - range.start) / 60) }, (_, i) => range.start + i * 60);
  const height = hours.length * HOUR;
  const y = (minute: number) => ((minute - range.start) / 60) * HOUR;
  const nowY = now !== null ? y(now) : null;
  const anyUntimed = day.columns.some((c) => c.untimed.length > 0);

  // A long day does not fit the window: start with "now" in view rather than 9 am.
  const placed = useRef(false);
  useEffect(() => {
    const el = scroller.current;
    if (placed.current || nowY === null || !el) return;
    placed.current = true;
    if (el.scrollHeight > el.clientHeight) el.scrollTop = Math.max(0, nowY - el.clientHeight / 2);
  }, [nowY]);

  return (
    <div ref={scroller} className={cn("min-h-0 flex-1 overflow-auto px-6 pb-5 transition-opacity duration-200", pending && "opacity-55")}>
      <section
        aria-label="The day by doctor"
        style={{ minWidth: minWidth(day.columns) }}
        className="overflow-clip rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line),var(--shadow-md)]"
      >
        <div className="sticky top-0 z-20 flex border-b border-line bg-surface/95 backdrop-blur">
          <div style={{ width: GUTTER }} className="shrink-0" />
          {day.columns.map((col) => (
            <div
              key={col.name}
              data-hue={col.hue}
              style={{ flex: weight(col.count, col.lanes) }}
              className="flex h-11 min-w-0 items-center gap-2 border-l border-line/80 px-3"
              title={col.count ? undefined : `${col.name}: no bookings`}
            >
              <HueDot className="size-2.5" />
              <h2 className={cn("truncate text-[13.5px] font-semibold tracking-[-0.01em]", col.count ? "text-ink" : "text-ink-3")}>{col.name}</h2>
              {col.count ? <span className="tnum ml-auto text-[12px] text-ink-3">{col.count}</span> : null}
            </div>
          ))}
        </div>

        {anyUntimed ? (
          <div className="flex border-b border-line bg-subtle/70">
            <div style={{ width: GUTTER }} className="shrink-0 px-2 py-2 text-right text-[11.5px] leading-tight text-ink-3">
              No time
            </div>
            {day.columns.map((col) => (
              <div key={col.name} style={{ flex: weight(col.count, col.lanes) }} className="flex min-w-0 flex-col gap-1 border-l border-line/80 p-1.5">
                {col.untimed.map((a) => (
                  <div key={a.id} className="flex min-w-0 items-center rounded-[10px] bg-surface pr-2 shadow-[inset_0_0_0_1px_var(--color-line)]">
                    <DoneTick appt={a} size="sm" canStatus={canStatus} onStatus={onStatus} />
                    <button type="button" onClick={() => onOpen(a.id)} className="min-w-0 flex-1 truncate py-1 text-left text-[12.5px] text-ink">
                      <span className="font-semibold">{a.customerName}</span>
                      {a.timeText ? <span className="text-ink-3"> · {a.timeText}</span> : null}
                    </button>
                  </div>
                ))}
              </div>
            ))}
          </div>
        ) : null}

        <div
          className="relative flex"
          style={{
            height,
            backgroundImage: "linear-gradient(to bottom, var(--color-line) 1px, transparent 1px)",
            backgroundSize: `100% ${HOUR}px`,
            backgroundPosition: "0 -1px",
          }}
        >
          {/* The part of the day that has passed. */}
          {nowY !== null ? (
            <div aria-hidden className="pointer-events-none absolute right-0 top-0 bg-ink/[0.03]" style={{ left: GUTTER, height: nowY }} />
          ) : null}

          <div style={{ width: GUTTER }} className="shrink-0" aria-hidden>
            {hours.map((h) => (
              <div key={h} style={{ height: HOUR }} className="tnum pr-2.5 pt-1 text-right text-[11.5px] text-ink-3">
                {formatMinutes(h).replace(":00", "")}
              </div>
            ))}
          </div>

          {day.columns.map((col) => (
            <div
              key={col.name}
              data-hue={col.hue}
              style={{ flex: weight(col.count, col.lanes) }}
              className="relative min-w-0 border-l border-line/80"
              aria-label={`${col.name}, ${col.count} appointments`}
            >
              {col.blocks.map((b) => (
                <Block
                  key={b.appt.id}
                  block={b}
                  top={y(b.start)}
                  height={((b.end - b.start) / 60) * HOUR}
                  highlighted={highlightIds.has(b.appt.id)}
                  columnDoctor={col.name === NO_DOCTOR ? null : col.name}
                  canStatus={canStatus}
                  canRemark={canRemark}
                  onStatus={onStatus}
                  onOpen={onOpen}
                />
              ))}
            </div>
          ))}

          {nowY !== null && now !== null ? (
            <div aria-hidden className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-ink" style={{ top: nowY }}>
              <span className="tnum absolute left-1 top-0 -translate-y-1/2 whitespace-nowrap rounded-full bg-ink px-2 text-[10.5px] font-semibold leading-[18px] text-white">
                Now {formatMinutes(now)}
              </span>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}

const EMPTY = 104; // width of a doctor's column on a day without bookings: room for the name, px

/**
 * A doctor with bookings side by side gets more of the width; a doctor with none keeps a narrow
 * column of fixed width (the day is visibly free, without taking room from the others).
 */
function weight(count: number, lanes: number): string {
  return count === 0 ? `0 0 ${EMPTY}px` : `${Math.min(6, lanes)} 1 0%`;
}

/** Narrowest the board may get before it scrolls sideways: every booking keeps room for a name. */
function minWidth(columns: { count: number; lanes: number }[]): number {
  return Math.max(980, GUTTER + columns.reduce((n, c) => n + (c.count ? c.lanes * 124 : EMPTY), 0));
}

function Block({
  block,
  top,
  height,
  highlighted,
  columnDoctor,
  canStatus,
  canRemark,
  onStatus,
  onOpen,
}: {
  block: DayBlock;
  top: number;
  height: number;
  highlighted: boolean;
  columnDoctor: string | null;
  canStatus: boolean;
  canRemark: boolean;
  onStatus: (id: number, status: ApptStatus) => void;
  onOpen: (id: number) => void;
}) {
  const { roomRules } = useApp();
  const treatmentsText = useTreatmentsText();
  const [open, setOpen] = useState(false);
  const a = block.appt;
  const meta = STATUS_META[a.status];
  const done = a.status === "done";
  const tall = height >= 84;
  const short = height < 50;
  const treatments = treatmentsText(a);
  const attending = a.doctor && columnDoctor && a.doctor !== columnDoctor ? a.doctor : "";
  const time = timeLabel(a, roomRules);
  const room = a.room || "no room yet";

  return (
    <div
      className={cn(
        "absolute flex overflow-hidden rounded-[10px] transition-shadow duration-150",
        short ? "items-center" : "items-start pt-1",
        meta.inactive
          ? "bg-[repeating-linear-gradient(135deg,var(--color-muted)_0_7px,var(--color-subtle)_7px_14px)] text-ink-3 shadow-[inset_0_0_0_1px_var(--color-line-strong)]"
          : done
            ? "bg-surface text-ink-2 shadow-[inset_0_0_0_1px_var(--color-line-strong)]"
            : "bg-(--hue-soft) text-ink shadow-[inset_0_0_0_1px_var(--hue-line)]",
        open && "shadow-[inset_0_0_0_2px_var(--color-ink)]",
        highlighted && "animate-flash",
      )}
      style={{
        top: top + 2,
        height: height - 4,
        left: `calc(${(block.lane / block.lanes) * 100}% + 3px)`,
        width: `calc(${100 / block.lanes}% - 6px)`,
      }}
    >
      <DoneTick appt={a} size={short ? "sm" : "md"} canStatus={canStatus} onStatus={onStatus} />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            title={`${a.customerName} · ${time}${treatments ? ` · ${treatments}` : ""} · ${room}`}
            className={cn("flex min-w-0 flex-1 flex-col gap-px self-stretch pr-2 text-left outline-offset-[-2px]", short ? "justify-center" : "pt-1")}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <span className={cn("truncate text-[13px] font-semibold leading-tight", a.status === "cancelled" && "line-through")}>{a.customerName}</span>
              {meta.inactive ? <span className="shrink-0 text-[11.5px] font-semibold text-danger-ink">{meta.label}</span> : null}
              {a.needsReview && !meta.inactive ? <CircleAlert className="size-3.5 shrink-0 text-warn" aria-label="Needs a look" /> : null}
              {short ? <span className="tnum truncate text-[12px] text-ink-3">· {time}</span> : null}
            </span>
            {short ? null : tall ? (
              <>
                <span className="tnum truncate text-[12px] leading-tight text-ink-3">
                  {time} · {room}
                  {attending ? ` · ${attending}` : ""}
                </span>
                {/* A third line for the treatments; the remark takes it when there are none, or a fourth when there is room. */}
                {treatments ? <span className="truncate text-[12px] leading-tight text-ink-3">{treatments}</span> : null}
                {a.remarks && (!treatments || height >= 104) ? (
                  <span className="truncate text-[12px] leading-tight text-ink-3">“{a.remarks}”</span>
                ) : null}
                {!treatments && !a.remarks ? <span className="truncate text-[12px] leading-tight text-ink-4">No treatment recorded</span> : null}
              </>
            ) : (
              <span className="tnum truncate text-[12px] leading-tight text-ink-3">
                {time}
                {treatments ? ` · ${treatments}` : ""} · {room}
              </span>
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent side="right" align="start" className="w-[320px]">
          <QuickPanel
            appt={a}
            rules={roomRules}
            canStatus={canStatus}
            canRemark={canRemark}
            onStatus={onStatus}
            onOpenFull={() => onOpen(a.id)}
            onClose={() => setOpen(false)}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

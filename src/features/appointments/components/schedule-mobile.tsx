"use client";

import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, Plus, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { Fragment, startTransition, useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { RealtimeRefresh } from "@/components/realtime-refresh";
import { HueDot } from "@/components/ui/badge";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/menu";
import { Orb } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { useAgent } from "@/features/agent/context";
import { can } from "@/features/auth/permissions";
import { useApp } from "@/features/reference/context";
import { useNowMinutes } from "@/features/rooms/components/room-choices";
import { RoomDayMobile } from "@/features/rooms/components/room-day-mobile";
import {
  addDays,
  formatDayFull,
  formatDayShort,
  formatTime,
  formatWeekday,
  formatWeekdayLong,
  relativeDayLabel,
  startOfWeek,
  type IsoDate,
} from "@/lib/dates";
import { cn, plural } from "@/lib/utils";
import { countsForMonthAction, setStatusAction } from "../actions";
import { byTime, startedCount } from "../day-layout";
import { useApptSheet } from "../sheet-context";
import { STATUS_META } from "../status";
import type { Appointment, ApptStatus } from "../types";
import { NowRow } from "./day-list";
import { DoneTick, timeLabel, useTreatmentsText } from "./quick-controls";
import { TagChip } from "./treatment-chip";

/**
 * One booking on the phone: tick it done on the left, tap the rest to open it (status, remark and
 * everything else are in the sheet that comes up).
 */
function DayRow({
  appt,
  highlighted,
  canStatus,
  onStatus,
}: {
  appt: Appointment;
  highlighted: boolean;
  canStatus: boolean;
  onStatus: (id: number, status: ApptStatus) => void;
}) {
  const sheet = useApptSheet();
  const { doctorByName, roomRules } = useApp();
  const treatmentsText = useTreatmentsText();
  const meta = STATUS_META[appt.status];
  const column = appt.listDoctor ?? appt.doctor;
  const treatments = treatmentsText(appt);
  const [clock, suffix] = formatTime(appt.timeStart).split(" ");
  return (
    <div
      className={cn(
        "flex min-h-[58px] items-center border-b border-line/60 pr-3 last:border-b-0",
        meta.inactive ? "bg-subtle/70 text-ink-3" : appt.status === "done" ? "text-ink-2" : "text-ink",
        highlighted && "animate-flash",
      )}
    >
      <DoneTick appt={appt} size="lg" canStatus={canStatus} onStatus={onStatus} />
      <button type="button" onClick={() => sheet.open(appt)} className="flex min-w-0 flex-1 items-center gap-2.5 py-2 text-left active:opacity-70">
        <span className="tnum w-[52px] shrink-0 text-[13.5px] font-semibold leading-tight">
          {clock || "--"}
          <span className="block text-[10.5px] font-medium uppercase tracking-wider text-ink-3">{suffix || "time"}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className={cn("truncate text-[15px] font-semibold tracking-[-0.01em]", appt.status === "cancelled" && "line-through")}>
              {appt.customerName}
            </span>
            {appt.tags.map((t) => (
              <TagChip key={t} tag={t} />
            ))}
            {meta.inactive ? <span className="shrink-0 text-[12px] font-semibold text-danger-ink">{meta.label}</span> : null}
            {appt.needsReview && !meta.inactive ? <CircleAlert className="size-3.5 shrink-0 text-warn" aria-label="To check" /> : null}
          </span>
          <span
            data-hue={column ? (doctorByName.get(column)?.color ?? "slate") : "slate"}
            className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-ink-3"
          >
            {column ? <HueDot className="size-1.5" /> : null}
            <span className="truncate">
              {[treatments || "No treatment", column, appt.room || (meta.inactive ? "" : "no room yet")].filter(Boolean).join(" · ")}
              {timeLabel(appt, roomRules).includes("–") ? ` · until ${formatTime(appt.timeEnd)}` : ""}
            </span>
          </span>
          {appt.remarks ? <span className="mt-0.5 block truncate text-[12.5px] text-ink-3">“{appt.remarks}”</span> : null}
        </span>
      </button>
    </div>
  );
}

/**
 * The whole day on a phone: a week strip to move around, every doctor's bookings in time order
 * (filter to one doctor with a tap), and each one a tap away from its sheet. Swipe left or right
 * for the next or the previous day.
 */
export function ScheduleMobile({
  date,
  by,
  appointments,
  counts,
  highlight,
  initialApptId,
}: {
  date: IsoDate;
  /** The day as a list of bookings in time order, or room by room. */
  by: "time" | "room";
  appointments: Appointment[];
  counts: Record<IsoDate, number>;
  highlight: number[];
  initialApptId: number | null;
}) {
  const { user, today, doctors } = useApp();
  const router = useRouter();
  const agent = useAgent();
  const sheet = useApptSheet();
  const [navigating, startNav] = useTransition();
  const [doctor, setDoctor] = useState<string | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [fetchedCounts, setFetchedCounts] = useState<Record<IsoDate, number>>({});
  const [flash, setFlash] = useState(() => new Set(highlight));
  const touch = useRef<{ x: number; y: number } | null>(null);

  const canKey = can(user, "key");
  const canStatus = can(user, "status");
  const weekStart = startOfWeek(date);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const relative = relativeDayLabel(date, today);

  const { setContextDate } = agent;
  useEffect(() => {
    setContextDate(date === today ? null : date);
  }, [date, today, setContextDate]);

  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !initialApptId) return;
    opened.current = true;
    sheet.open(appointments.find((a) => a.id === initialApptId) ?? initialApptId);
  }, [initialApptId, appointments, sheet]);

  const url = (day: IsoDate, layout: "time" | "room" = by) => `/schedule?date=${day}${layout === "room" ? "&by=room" : ""}`;

  useEffect(() => {
    const suffix = by === "room" ? "&by=room" : "";
    router.prefetch(`/schedule?date=${addDays(date, -1)}${suffix}`);
    router.prefetch(`/schedule?date=${addDays(date, 1)}${suffix}`);
  }, [router, date, by]);

  useEffect(() => {
    if (highlight.length === 0) return;
    const t = setTimeout(() => setFlash(new Set()), 2600);
    return () => clearTimeout(t);
  }, [highlight]);

  function go(next: IsoDate, layout: "time" | "room" = by) {
    setCalendarOpen(false);
    startNav(() => router.push(url(next, layout)));
  }

  // The doctor lists that have bookings today, in the configured order, for the filter.
  const lists = useMemo(() => {
    const tally = new Map<string, number>();
    for (const a of appointments) {
      const key = a.listDoctor ?? a.doctor ?? "No doctor";
      tally.set(key, (tally.get(key) ?? 0) + 1);
    }
    const ordered = doctors.filter((d) => tally.has(d.name)).map((d) => ({ name: d.name, hue: d.color, count: tally.get(d.name)! }));
    for (const [name, count] of tally) if (!ordered.some((o) => o.name === name)) ordered.push({ name, hue: "slate", count });
    return ordered;
  }, [appointments, doctors]);

  // The tick answers at once; the server's answer follows.
  const [optimistic, applyStatus] = useOptimistic(appointments, (list, change: { id: number; status: ApptStatus }) =>
    list.map((a) => (a.id === change.id ? { ...a, status: change.status } : a)),
  );
  function changeStatus(id: number, status: ApptStatus) {
    startTransition(async () => {
      applyStatus({ id, status });
      const res = await setStatusAction(id, status);
      if (!res.ok) toast.error(res.error);
    });
  }

  const visible = (doctor ? optimistic.filter((a) => (a.listDoctor ?? a.doctor ?? "No doctor") === doctor) : optimistic).slice().sort(byTime);
  const now = useNowMinutes(date === today);
  const started = now === null ? -1 : startedCount(visible, now);
  const done = optimistic.filter((a) => a.status === "done").length;
  const dayLabel = relative ? relative.toLowerCase() : `${formatWeekday(date)} ${formatDayShort(date)}`;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <RealtimeRefresh />

      <header className="shrink-0 px-4 pt-2">
        <div className="flex items-center gap-2">
          <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
            <PopoverTrigger asChild>
              <button type="button" className="group -ml-1 flex min-w-0 items-center gap-1.5 rounded-xl px-1 text-left" aria-label="Choose a date">
                <h1 className="title truncate text-[32px] text-ink">{relative ?? formatWeekdayLong(date)}</h1>
                <ChevronDown className="mt-1.5 size-4 shrink-0 text-ink-3 transition-transform group-data-[state=open]:rotate-180" />
              </button>
            </PopoverTrigger>
            <PopoverContent>
              <Calendar
                value={date}
                today={today}
                counts={{ ...fetchedCounts, ...counts }}
                onSelect={go}
                onMonthChange={(month) => {
                  void countsForMonthAction(month).then((res) => {
                    if (res.ok) setFetchedCounts((prev) => ({ ...prev, ...res.data }));
                  });
                }}
              />
            </PopoverContent>
          </Popover>
          <span className="ml-auto flex items-center gap-1.5">
            {date !== today ? (
              <button
                type="button"
                onClick={() => go(today)}
                className="glass inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-ink-2 active:scale-95"
              >
                <CalendarDays className="size-4" />
                Today
              </button>
            ) : null}
            {canKey ? (
              <button
                type="button"
                onClick={() => agent.newAppointment(date)}
                aria-label="New appointment"
                className="glass inline-flex size-9 items-center justify-center rounded-full text-ink-2 active:scale-95"
              >
                <Plus className="size-[18px]" />
              </button>
            ) : null}
          </span>
        </div>
        <p className="tnum mt-0.5 text-[13.5px] text-ink-3">
          {formatDayFull(date)} · {plural(appointments.length, "appointment")}
          {done ? ` · ${done} done` : ""}
        </p>

        {/* The week: tap a day. Dots mark days that have bookings. */}
        <div className="mt-3 flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => go(addDays(date, -7))}
            aria-label="Previous week"
            className="inline-flex h-12 w-6 shrink-0 items-center justify-center rounded-full text-ink-4 active:bg-ink/[0.06]"
          >
            <ChevronLeft className="size-4" />
          </button>
          <div className="grid flex-1 grid-cols-7 gap-1">
            {days.map((d) => {
              const selected = d === date;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => go(d)}
                  aria-label={formatDayFull(d)}
                  aria-current={selected ? "date" : undefined}
                  className={cn(
                    "flex flex-col items-center gap-1 rounded-2xl pb-1.5 pt-2 transition-colors duration-200",
                    selected
                      ? "bg-ink text-white shadow-[0_6px_16px_-6px_oklch(0.2_0.03_280/0.6)]"
                      : d === today
                        ? "bg-accent-soft text-accent-ink"
                        : "text-ink-2 active:bg-ink/[0.06]",
                  )}
                >
                  <span className={cn("text-[10.5px] font-medium uppercase tracking-wider", selected ? "text-white/70" : "text-ink-3")}>
                    {formatWeekday(d).slice(0, 2)}
                  </span>
                  <span className="tnum text-[16px] font-semibold leading-none">{Number(d.slice(8))}</span>
                  <span
                    className={cn(
                      "size-1 rounded-full",
                      counts[d] ? (selected ? "bg-white/80" : "bg-accent") : "bg-transparent",
                    )}
                  />
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => go(addDays(date, 7))}
            aria-label="Next week"
            className="inline-flex h-12 w-6 shrink-0 items-center justify-center rounded-full text-ink-4 active:bg-ink/[0.06]"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>

        <Segmented
          label="Show the day as"
          stretch
          className="mt-3"
          value={by}
          onChange={(v) => go(date, v)}
          options={[
            { value: "time", label: "Bookings", count: appointments.length },
            { value: "room", label: "Rooms" },
          ]}
        />

        {by === "time" && lists.length > 1 ? (
          <div className="no-scrollbar -mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 pb-1" role="group" aria-label="Filter by doctor">
            <button
              type="button"
              aria-pressed={doctor === null}
              onClick={() => setDoctor(null)}
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors",
                doctor === null ? "bg-ink text-white" : "glass text-ink-2",
              )}
            >
              All
              <span className="tnum opacity-70">{appointments.length}</span>
            </button>
            {lists.map((l) => (
              <button
                key={l.name}
                type="button"
                data-hue={l.hue}
                aria-pressed={doctor === l.name}
                onClick={() => setDoctor(doctor === l.name ? null : l.name)}
                className={cn(
                  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors",
                  doctor === l.name ? "bg-ink text-white" : "glass text-ink-2",
                )}
              >
                <span className="size-2 rounded-full bg-(--hue)" />
                {l.name}
                <span className="tnum opacity-70">{l.count}</span>
              </button>
            ))}
          </div>
        ) : null}
      </header>

      <div
        className={cn("min-h-0 flex-1 overflow-y-auto px-4 pb-24 pt-2.5 transition-opacity duration-200", navigating && "opacity-50")}
        onTouchStart={(e) => {
          touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }}
        onTouchEnd={(e) => {
          const from = touch.current;
          touch.current = null;
          if (!from) return;
          const dx = e.changedTouches[0].clientX - from.x;
          const dy = e.changedTouches[0].clientY - from.y;
          if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.8) go(addDays(date, dx < 0 ? 1 : -1));
        }}
      >
        {by === "room" ? (
          <RoomDayMobile date={date} appointments={appointments} canKey={canKey} />
        ) : visible.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 pb-10 text-center">
            <Orb size={40} />
            <p className="mt-3 text-[16px] font-semibold tracking-[-0.015em] text-ink">Nothing booked for {dayLabel}</p>
            <p className="max-w-[260px] text-[13.5px] leading-relaxed text-ink-3">
              {canKey ? "Tell MJ AI who is coming and it will fill this day in." : "Bookings will appear here as they are keyed in."}
            </p>
          </div>
        ) : (
          <div className="overflow-clip rounded-[20px] bg-surface shadow-[0_0_0_1px_var(--color-line),var(--shadow-sm)]">
            {now !== null && started === 0 ? <NowRow now={now} /> : null}
            {visible.map((a, i) => (
              <Fragment key={a.id}>
                <DayRow appt={a} highlighted={flash.has(a.id)} canStatus={canStatus} onStatus={changeStatus} />
                {now !== null && started === i + 1 ? <NowRow now={now} /> : null}
              </Fragment>
            ))}
          </div>
        )}
      </div>

      {/* The fast way in: book for the day on screen by telling MJ AI. */}
      {canKey ? (
        <button
          type="button"
          onClick={() => agent.summon({ defaultDate: date })}
          className="bg-ai absolute bottom-3 left-1/2 inline-flex h-11 -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full pl-2 pr-4 text-[14px] font-medium text-white shadow-[inset_0_1px_0_oklch(1_0_0/0.3),0_12px_28px_-10px_oklch(0.6_0.24_292/0.85)] active:scale-95"
        >
          <span className="flex size-7 items-center justify-center rounded-full bg-white/20">
            <Sparkles className="size-4" />
          </span>
          Book for {dayLabel} with MJ AI
        </button>
      ) : null}
    </div>
  );
}

"use client";

import { ArrowUp, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { RealtimeRefresh } from "@/components/realtime-refresh";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger, Tooltip } from "@/components/ui/menu";
import { EmptyState, Kbd, Orb } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { useAgent } from "@/features/agent/context";
import { can, canSetRemarks } from "@/features/auth/permissions";
import { useApp } from "@/features/reference/context";
import { RoomBoard } from "@/features/rooms/components/room-board";
import {
  addDays,
  endOfMonth,
  formatDayFull,
  formatDayShort,
  formatRange,
  formatWeekday,
  formatWeekdayLong,
  relativeDayLabel,
  startOfMonth,
  startOfWeek,
  type IsoDate,
} from "@/lib/dates";
import { cn, plural } from "@/lib/utils";
import { countsForMonthAction, setStatusAction } from "../actions";
import { useApptSheet } from "../sheet-context";
import { isInactive } from "../status";
import type { Appointment, ApptStatus } from "../types";
import { ApptCard } from "./appt-card";
import { DayList } from "./day-list";
import { DayTimeline } from "./day-timeline";

type View = "day" | "week";
/**
 * How the day is laid out: a column per doctor list on a clock, a lane per room with the day left
 * to right, or one thin row per booking.
 */
export type DayLayout = "doctor" | "room" | "list";

function scheduleUrl(date: IsoDate, view: View, by: DayLayout = "doctor") {
  return `/schedule?date=${date}${view === "week" ? "&view=week" : by === "doctor" ? "" : `&by=${by}`}`;
}

/** True while the user is typing somewhere or a dialog is open: page shortcuts must stay quiet. */
function shortcutsBlocked(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return true;
  return !!document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]');
}

/**
 * MJ AI on the board: type a booking for the day on screen and it goes to the agent, which opens
 * beside the board with the result to confirm.
 */
function DayBar({ date, label }: { date: IsoDate; label: string }) {
  const agent = useAgent();
  const [text, setText] = useState("");

  function send() {
    const value = text.trim();
    if (!value) {
      agent.summon({ defaultDate: date });
      return;
    }
    agent.summon({ text: value, submit: true, defaultDate: date });
    setText("");
  }

  return (
    <div className="ai-frame group flex h-11 items-center gap-2.5 rounded-full bg-surface pl-3 pr-1.5 shadow-sm transition-shadow duration-300 [--ai-frame-opacity:0.5] focus-within:shadow-glow focus-within:[--ai-frame-opacity:1] hover:[--ai-frame-opacity:0.85]">
      <Orb size={22} thinking={agent.busy} />
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
        data-day-bar
        placeholder={`Tell MJ AI what to book for ${label}: “Alice Tan 9.15am cholesterol drip VIP 3, Dr Tong”`}
        aria-label="Tell MJ AI what to book for this day"
        className="h-full min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-3"
      />
      <Kbd className="group-focus-within:hidden">/</Kbd>
      <button
        type="button"
        onClick={send}
        aria-label="Send to MJ AI"
        className={cn(
          "inline-flex size-8 items-center justify-center rounded-full transition-[background-color,box-shadow] duration-200",
          text.trim()
            ? "bg-ai text-white shadow-[0_6px_16px_-6px_oklch(0.6_0.24_292/0.8)]"
            : "bg-ink/[0.06] text-ink-3 hover:bg-ink/10",
        )}
      >
        <ArrowUp className="size-4" strokeWidth={2.6} />
      </button>
    </div>
  );
}

export function ScheduleView({
  date,
  view,
  by,
  appointments,
  counts,
  highlight,
  initialApptId,
}: {
  date: IsoDate;
  view: View;
  by: DayLayout;
  appointments: Appointment[];
  counts: Record<IsoDate, number>;
  /** Ids of appointments that were just saved, to flash on the board. */
  highlight: number[];
  initialApptId: number | null;
}) {
  const { user, today } = useApp();
  const router = useRouter();
  const agent = useAgent();
  const sheet = useApptSheet();
  const [navigating, startNav] = useTransition();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [fetchedCounts, setFetchedCounts] = useState<Record<IsoDate, number>>({});
  const [highlightIds, setHighlightIds] = useState(() => new Set(highlight));

  // Calendar dots. The server sends fresh counts for the month on screen (plus a week either side) on
  // every refresh, so inside that range its numbers win; other months come from what the calendar fetched.
  const monthCounts = useMemo(() => {
    const from = addDays(startOfMonth(date), -7);
    const to = addDays(endOfMonth(date), 7);
    const merged: Record<IsoDate, number> = { ...counts };
    for (const [day, n] of Object.entries(fetchedCounts)) if (day < from || day > to) merged[day] = n;
    return merged;
  }, [counts, fetchedCounts, date]);

  const [optimistic, applyStatus] = useOptimistic(
    appointments,
    (list, change: { id: number; status: ApptStatus }) =>
      list.map((a) => (a.id === change.id ? { ...a, status: change.status } : a)),
  );

  const canStatus = can(user, "status");
  const canKey = can(user, "key");
  const canRemark = canSetRemarks(user);
  const step = view === "week" ? 7 : 1;
  const weekStart = startOfWeek(date);

  // MJ AI books for the day on screen when a message gives no date.
  const { setContextDate } = agent;
  useEffect(() => {
    setContextDate(date === today ? null : date);
  }, [date, today, setContextDate]);

  // A link straight to one appointment opens its sheet, once.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !initialApptId) return;
    opened.current = true;
    sheet.open(appointments.find((a) => a.id === initialApptId) ?? initialApptId);
  }, [initialApptId, appointments, sheet]);

  // Neighbouring days load ahead of the click.
  useEffect(() => {
    router.prefetch(scheduleUrl(addDays(date, -step), view, by));
    router.prefetch(scheduleUrl(addDays(date, step), view, by));
  }, [router, date, step, view, by]);

  // Drop the one-off highlight (and its URL parameter) after the flash.
  useEffect(() => {
    if (highlight.length === 0) return;
    const t = setTimeout(() => {
      setHighlightIds(new Set());
      const url = new URL(window.location.href);
      url.searchParams.delete("hl");
      window.history.replaceState(null, "", url);
    }, 2600);
    return () => clearTimeout(t);
  }, [highlight]);

  function go(next: IsoDate, nextView: View = view, nextBy: DayLayout = by) {
    setCalendarOpen(false);
    startNav(() => router.push(scheduleUrl(next, nextView, nextBy)));
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || shortcutsBlocked(e.target)) return;
      if (e.key === "ArrowLeft") startNav(() => router.push(scheduleUrl(addDays(date, -step), view, by)));
      else if (e.key === "ArrowRight") startNav(() => router.push(scheduleUrl(addDays(date, step), view, by)));
      else if (e.key.toLowerCase() === "t") startNav(() => router.push(scheduleUrl(today, view, by)));
      else if (e.key === "/") {
        e.preventDefault();
        document.querySelector<HTMLInputElement>("[data-day-bar]")?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router, date, step, view, by, today]);

  function changeStatus(id: number, status: ApptStatus) {
    startTransition(async () => {
      applyStatus({ id, status });
      const res = await setStatusAction(id, status);
      if (!res.ok) toast.error(res.error);
    });
  }

  function open(id: number) {
    sheet.open(optimistic.find((a) => a.id === id) ?? id);
  }

  const stats = useMemo(() => {
    const done = optimistic.filter((a) => a.status === "done").length;
    const off = optimistic.filter((a) => isInactive(a.status)).length;
    const review = optimistic.filter((a) => a.needsReview && !isInactive(a.status)).length;
    return { total: optimistic.length, done, off, review };
  }, [optimistic]);

  const relative = relativeDayLabel(date, today);
  const title = view === "week" ? formatRange(weekStart, addDays(weekStart, 6)) : formatDayFull(date);
  const dayLabel = relative ? relative.toLowerCase() : `${formatWeekdayLong(date)} ${formatDayShort(date)}`;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <RealtimeRefresh />

      <header className="flex flex-col gap-3.5 px-6 pb-4 pt-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex items-center gap-1">
            <Tooltip label={view === "week" ? "Previous week" : "Previous day"} shortcut="←">
              <Button
                variant="secondary"
                size="icon"
                className="rounded-full"
                onClick={() => go(addDays(date, -step))}
                aria-label={view === "week" ? "Previous week" : "Previous day"}
              >
                <ChevronLeft />
              </Button>
            </Tooltip>
            <Tooltip label={view === "week" ? "Next week" : "Next day"} shortcut="→">
              <Button
                variant="secondary"
                size="icon"
                className="rounded-full"
                onClick={() => go(addDays(date, step))}
                aria-label={view === "week" ? "Next week" : "Next day"}
              >
                <ChevronRight />
              </Button>
            </Tooltip>
          </div>

          <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="group -mx-1.5 flex min-w-0 items-center gap-2 rounded-xl px-2 py-1 text-left transition-colors hover:bg-ink/[0.045]"
                aria-label={`${title}. Choose another date`}
              >
                <h1 className="title truncate text-[30px] text-ink">{title}</h1>
                <ChevronDown className="mt-1 size-4 shrink-0 text-ink-3 transition-transform group-data-[state=open]:rotate-180" />
              </button>
            </PopoverTrigger>
            <PopoverContent>
              <Calendar
                value={date}
                today={today}
                counts={monthCounts}
                onSelect={(day) => go(day)}
                onMonthChange={(month) => {
                  void countsForMonthAction(month).then((res) => {
                    if (res.ok) setFetchedCounts((prev) => ({ ...prev, ...res.data }));
                  });
                }}
              />
            </PopoverContent>
          </Popover>

          {view === "day" && relative ? (
            <Badge tone={relative === "Today" ? "accent" : "neutral"} className="h-6 px-2.5 text-[12px]">
              {relative}
            </Badge>
          ) : null}
          {date !== today ? (
            <Tooltip label="Jump to today" shortcut="T">
              <Button variant="ghost" size="sm" onClick={() => go(today)}>
                <CalendarDays />
                Today
              </Button>
            </Tooltip>
          ) : null}

          <div className="ml-auto flex items-center gap-2">
            {view === "day" ? (
              <Segmented
                label="Lay the day out by"
                value={by}
                onChange={(v) => go(date, "day", v)}
                options={[
                  { value: "doctor", label: "By doctor" },
                  { value: "room", label: "By room" },
                  { value: "list", label: "List" },
                ]}
              />
            ) : null}
            <Segmented
              label="View"
              value={view}
              onChange={(v) => go(date, v)}
              options={[
                { value: "day", label: "Day" },
                { value: "week", label: "Week" },
              ]}
            />
            {canKey ? (
              <Button variant="primary" onClick={() => agent.newAppointment(date)}>
                <Plus />
                New appointment
              </Button>
            ) : null}
          </div>
        </div>

        {canKey ? <DayBar date={date} label={dayLabel} /> : null}

        <p className="tnum flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-3" aria-live="polite">
          <span className="font-medium text-ink-2">{plural(stats.total, "appointment")}</span>
          {stats.done ? <span>· {stats.done} done</span> : null}
          {stats.off ? <span>· {stats.off} did not happen</span> : null}
          {stats.review ? <span className="text-warn-ink">· {stats.review} to check</span> : null}
        </p>
      </header>

      {view === "day" ? (
        optimistic.length === 0 ? (
          <div className={cn("flex flex-1 items-center justify-center transition-opacity", navigating && "opacity-55")}>
            <EmptyState
              icon={<CalendarDays />}
              title={`Nothing booked for ${relative ? relative.toLowerCase() : formatDayShort(date)}`}
              action={
                canKey ? (
                  <Button variant="secondary" onClick={() => agent.newAppointment(date)}>
                    <Plus />
                    New appointment
                  </Button>
                ) : undefined
              }
            >
              {canKey
                ? "Type or paste a booking in the bar above and MJ AI will read it for you."
                : "Bookings for this day will appear here as soon as they are keyed in."}
            </EmptyState>
          </div>
        ) : by === "room" ? (
          <RoomBoard date={date} appointments={optimistic} onOpen={open} canKey={canKey} pending={navigating} />
        ) : by === "list" ? (
          <DayList
            date={date}
            appointments={optimistic}
            onOpen={open}
            onStatus={changeStatus}
            canStatus={canStatus}
            canRemark={canRemark}
            onNew={canKey ? () => agent.newAppointment(date) : undefined}
            highlightIds={highlightIds}
            pending={navigating}
          />
        ) : (
          <DayTimeline
            date={date}
            appointments={optimistic}
            onOpen={open}
            onStatus={changeStatus}
            canStatus={canStatus}
            canRemark={canRemark}
            highlightIds={highlightIds}
            pending={navigating}
          />
        )
      ) : (
        <WeekBoard
          weekStart={weekStart}
          appointments={optimistic}
          onOpen={open}
          onDay={(day) => go(day, "day")}
          pending={navigating}
        />
      )}
    </div>
  );
}

/** Monday to Sunday at a glance. Clicking a day header opens that day's board. */
function WeekBoard({
  weekStart,
  appointments,
  onOpen,
  onDay,
  pending,
}: {
  weekStart: IsoDate;
  appointments: Appointment[];
  onOpen: (id: number) => void;
  onDay: (day: IsoDate) => void;
  pending: boolean;
}) {
  const { today } = useApp();
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const byDay = new Map<IsoDate, Appointment[]>();
  for (const a of appointments) {
    const list = byDay.get(a.date);
    if (list) list.push(a);
    else byDay.set(a.date, [a]);
  }

  return (
    <div
      className={cn(
        "flex min-h-0 flex-1 gap-2.5 overflow-x-auto px-6 pb-5 transition-opacity duration-200",
        pending && "opacity-55",
      )}
    >
      {days.map((day) => {
        const list = (byDay.get(day) ?? []).slice().sort((a, b) => {
          const off = Number(isInactive(a.status)) - Number(isInactive(b.status));
          return off || (a.timeStart ?? "99:99").localeCompare(b.timeStart ?? "99:99") || a.id - b.id;
        });
        const isToday = day === today;
        return (
          <section
            key={day}
            aria-label={`${formatDayFull(day)}, ${list.length} appointments`}
            className={cn(
              "flex min-h-0 min-w-[196px] flex-1 flex-col rounded-[18px]",
              isToday ? "bg-accent-soft/60 shadow-[inset_0_0_0_1px_var(--color-accent-line)]" : "bg-ink/[0.03]",
            )}
          >
            <button
              type="button"
              onClick={() => onDay(day)}
              className="flex items-baseline gap-1.5 rounded-t-[18px] px-3.5 pb-2 pt-3 text-left hover:bg-ink/[0.03]"
            >
              <span className={cn("text-[13px] font-semibold", isToday ? "text-accent-ink" : "text-ink")}>
                {formatWeekday(day)}
              </span>
              <span className="tnum text-[13px] text-ink-3">{Number(day.slice(8))}</span>
              <span className="tnum ml-auto rounded-full bg-surface px-1.5 text-[11px] font-medium leading-5 text-ink-3 shadow-xs">
                {list.length}
              </span>
            </button>
            <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-1.5 pb-1.5">
              {list.length === 0 ? (
                <p className="px-1 py-6 text-center text-[12.5px] text-ink-4">No bookings</p>
              ) : (
                list.map((a) => <ApptCard key={a.id} appt={a} onOpen={onOpen} canStatus={false} compact showDoctor />)
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

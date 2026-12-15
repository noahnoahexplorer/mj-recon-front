"use client";

import { Check, ChevronDown, DoorOpen, Users } from "lucide-react";
import { useEffect, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/menu";
import { Spinner } from "@/components/ui/misc";
import { listDayAction } from "@/features/appointments/actions";
import type { Appointment } from "@/features/appointments/types";
import { useApp } from "@/features/reference/context";
import { formatDayShort, isIsoDate, type IsoDate } from "@/lib/dates";
import { APP_TIMEZONE } from "@/lib/env";
import { cn } from "@/lib/utils";
import { assignRoomAction } from "../actions";
import { formatSpan, roomChoices, roomKey, slotOf, type RoomChoice, type Slot } from "../occupancy";
import type { Room } from "../types";

/**
 * The minute of the day in the clinic's time zone, refreshed every half minute. Null until the
 * browser has mounted (the server cannot know "now" for a page that is cached as a shell) and
 * whenever `active` is false.
 */
export function useNowMinutes(active: boolean): number | null {
  const minute = useSyncExternalStore(everyHalfMinute, clinicMinute, () => null);
  return active ? minute : null;
}

function everyHalfMinute(onTick: () => void) {
  const timer = setInterval(onTick, 30_000);
  return () => clearInterval(timer);
}

const CLOCK = new Intl.DateTimeFormat("en-GB", { timeZone: APP_TIMEZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function clinicMinute(): number {
  const parts = CLOCK.formatToParts(new Date());
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return (n("hour") % 24) * 60 + n("minute");
}

/** A room's day as one thin bar: when it is taken, where this booking would sit, and now. */
export function RoomStrip({
  busy,
  mine,
  blocked = false,
  now = null,
  className,
}: {
  busy: Slot[];
  /** The booking being placed, outlined on the bar. */
  mine?: Slot | null;
  /** This booking cannot go here: its outline is drawn in the warning colour. */
  blocked?: boolean;
  now?: number | null;
  className?: string;
}) {
  const all = mine ? [...busy, mine] : busy;
  const start = Math.min(9 * 60, ...all.map((s) => Math.floor(s.start / 60) * 60));
  const end = Math.max(18 * 60, ...all.map((s) => Math.ceil(s.end / 60) * 60));
  const span = end - start;
  const pos = (s: Slot) => ({ left: `${((s.start - start) / span) * 100}%`, width: `${((s.end - s.start) / span) * 100}%` });
  return (
    <span aria-hidden className={cn("relative block h-2.5 rounded-[4px] bg-ink/[0.07]", className)}>
      {busy.map((s, i) => (
        <span key={i} className="absolute inset-y-0 rounded-[3px] bg-ink-4" style={pos(s)} />
      ))}
      {mine ? (
        <span
          className={cn("absolute -inset-y-[3px] rounded-[5px] border-2", blocked ? "border-danger" : "border-ink")}
          style={pos(mine)}
        />
      ) : null}
      {now !== null && now >= start && now <= end ? (
        <span className="absolute -inset-y-[3px] w-[2px] rounded-full bg-ink" style={{ left: `${((now - start) / span) * 100}%` }} />
      ) : null}
    </span>
  );
}

export function PaxLabel({ room, className }: { room: Pick<Room, "pax">; className?: string }) {
  return room.pax === null ? null : (
    <span className={cn("tnum whitespace-nowrap text-[12px] text-ink-3", className)}>{room.pax} pax</span>
  );
}

/**
 * Every room for one booking: free, taken by another group, or too small. A taken room can still
 * be chosen by saying the two bookings come together (they then share it as one group).
 */
export function RoomChoiceList({
  choices,
  mine,
  selectedRoomId,
  pending = false,
  onPick,
}: {
  choices: RoomChoice<Appointment>[];
  mine: Slot | null;
  selectedRoomId: number | null;
  pending?: boolean;
  onPick: (room: Room, joinWith: number | null) => void;
}) {
  if (choices.length === 0) {
    return <p className="px-1 py-3 text-[13px] leading-snug text-ink-3">No rooms yet. An admin adds them under Settings.</p>;
  }
  return (
    <ul className="flex flex-col gap-1">
      {choices.map((c) => {
        const selected = c.room.id === selectedRoomId;
        const pickable = c.state === "free" || c.state === "unknown";
        const tone =
          c.state === "taken" ? "text-danger-ink" : c.state === "small" ? "text-warn-ink" : c.state === "free" ? "text-ok-ink" : "text-ink-3";
        return (
          <li
            key={c.room.id}
            className={cn(
              "rounded-xl border transition-colors",
              selected ? "border-ink bg-surface shadow-[0_0_0_1px_var(--color-ink)]" : "border-line",
              pickable ? "bg-surface" : "bg-subtle",
            )}
          >
            <button
              type="button"
              disabled={!pickable || pending}
              aria-pressed={selected}
              onClick={() => onPick(c.room, null)}
              className={cn(
                "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left outline-offset-2 mobile:py-2.5",
                pickable ? "hover:bg-ink/[0.03]" : "cursor-not-allowed",
              )}
            >
              <span className="flex w-[148px] shrink-0 flex-col gap-0.5">
                <span className="flex items-baseline gap-1.5">
                  <span className={cn("truncate text-[13.5px] font-semibold", pickable ? "text-ink" : "text-ink-2")}>{c.room.name}</span>
                  <PaxLabel room={c.room} />
                  {selected ? <Check className="size-3.5 shrink-0 self-center text-ink" strokeWidth={2.6} /> : null}
                </span>
                <span className={cn("text-[12px] leading-snug [overflow-wrap:anywhere]", tone)}>
                  {c.state === "taken" ? `Taken: ${c.hint}` : c.hint}
                </span>
              </span>
              <RoomStrip busy={c.busy} mine={mine} blocked={c.state === "taken"} className="min-w-0 flex-1" />
            </button>
            {c.state === "taken" && c.joinWith !== null ? (
              <div className="flex items-center gap-2 border-t border-line px-3 py-1.5">
                <Users className="size-3.5 shrink-0 text-ink-3" />
                <span className="min-w-0 flex-1 text-[12px] leading-snug text-ink-3">Coming together? They share the room as one group.</span>
                <Button variant="secondary" size="xs" disabled={pending} onClick={() => onPick(c.room, c.joinWith)}>
                  They come together
                </Button>
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function RuleNote() {
  const { roomRules } = useApp();
  return (
    <p className="rounded-lg bg-ink/[0.04] px-2.5 py-2 text-[12px] leading-snug text-ink-3">
      {roomRules.oneGroup ? "A room takes one group at a time, up to its pax. " : "A room takes people up to its pax. "}
      A booking with no end time holds its room for {roomRules.defaultMinutes} minutes.
    </p>
  );
}

/**
 * The Room field of the appointment form. Shows what each room looks like at the booking's time
 * (it reads that day's bookings when opened) and hands back the room's name, plus the booking it
 * comes with when the person says the two share the room.
 */
export function RoomPickerField({
  id,
  value,
  date,
  timeStart,
  timeEnd,
  apptId,
  groupId,
  onChange,
}: {
  id?: string;
  /** Room name as on the draft. */
  value: string;
  date: IsoDate | null;
  timeStart: string | null;
  timeEnd: string | null;
  /** Editing a saved booking: it is left out of the count so it does not block itself. */
  apptId?: number;
  groupId: string | null;
  onChange: (room: string, joinWith: number | null) => void;
}) {
  const { rooms, roomRules } = useApp();
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState<{ date: IsoDate; appts: Appointment[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [joined, setJoined] = useState<string | null>(null);

  const current = useMemo(() => rooms.find((r) => roomKey(r.name) === roomKey(value)) ?? null, [rooms, value]);
  const loaded = day && day.date === date ? day.appts : null;

  useEffect(() => {
    if (!open || !isIsoDate(date)) return;
    let stale = false;
    void listDayAction(date).then((res) => {
      if (stale) return;
      if (res.ok) setDay({ date, appts: res.data });
      setFailed(!res.ok);
    });
    return () => {
      stale = true;
    };
  }, [open, date]);

  const me = { id: apptId ?? null, timeStart, timeEnd, groupId, roomId: current?.id ?? null };
  const mine = slotOf(me, roomRules);
  const choices = loaded ? roomChoices(rooms, loaded, me, roomRules) : [];

  return (
    <div className="flex flex-col gap-1.5">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            id={id}
            className={cn(
              "inline-flex h-9.5 w-full items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 text-left text-[13.5px] text-ink shadow-xs outline-none mobile:h-11.5 mobile:text-[16px]",
              "transition-[border-color,box-shadow] duration-200 hover:border-line-strong focus:border-accent/55 focus:ring-4 focus:ring-accent/12",
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              <DoorOpen className="size-3.5 shrink-0 text-ink-3" />
              {value ? (
                <span className="flex min-w-0 items-baseline gap-1.5">
                  <span className="truncate">{current?.name ?? value}</span>
                  {current ? <PaxLabel room={current} /> : null}
                </span>
              ) : (
                <span className="text-ink-3">No room yet</span>
              )}
            </span>
            <ChevronDown className="size-3.5 shrink-0 text-ink-3" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="flex max-h-[min(560px,80dvh)] w-[min(400px,calc(100vw-32px))] flex-col gap-2.5 overflow-y-auto">
          <p className="text-[12.5px] leading-snug text-ink-2">
            {isIsoDate(date) ? formatDayShort(date) : "No date yet"}
            {mine ? ` · ${formatSpan(mine.start, mine.end)}${mine.endAssumed ? " (usual length)" : ""}` : " · no time yet"}
          </p>
          {!isIsoDate(date) ? (
            <p className="py-2 text-[13px] leading-snug text-ink-3">Choose the date first: a room is free or taken on a day.</p>
          ) : failed ? (
            <p className="py-2 text-[13px] leading-snug text-danger-ink">Couldn&apos;t read that day&apos;s bookings. Close this and try again.</p>
          ) : !loaded ? (
            <p className="flex items-center gap-2 py-2 text-[13px] text-ink-3">
              <Spinner /> Checking the rooms…
            </p>
          ) : (
            <RoomChoiceList
              choices={choices}
              mine={mine}
              selectedRoomId={current?.id ?? null}
              onPick={(room, joinWith) => {
                const mate = joinWith ? loaded.find((a) => a.id === joinWith) : null;
                setJoined(mate ? mate.customerName : null);
                onChange(room.name, joinWith);
                setOpen(false);
              }}
            />
          )}
          <RuleNote />
          {value ? (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => {
                setJoined(null);
                onChange("", null);
                setOpen(false);
              }}
            >
              No room for now
            </Button>
          ) : null}
        </PopoverContent>
      </Popover>
      {value && !current ? (
        <p className="text-[12px] leading-snug text-warn-ink">
          “{value}” is not in the room list, so it is not on the room board. Pick a room, or ask an admin to add it.
        </p>
      ) : joined ? (
        <p className="text-[12px] leading-snug text-ink-3">Comes with {joined}: saved as one group.</p>
      ) : null}
    </div>
  );
}

/**
 * "Choose room" for a booking that is already saved (the room board's tray, the phone's room
 * list). Saves straight away; the database refuses with a reason if someone took the room meanwhile.
 */
export function AssignRoomButton({
  appt,
  dayAppts,
  label = "Choose room",
  variant = "secondary",
}: {
  appt: Appointment;
  /** The bookings of the same day, already on screen. */
  dayAppts: Appointment[];
  label?: string;
  variant?: "secondary" | "ghost";
}) {
  const { rooms, roomRules } = useApp();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const me = { id: appt.id, timeStart: appt.timeStart, timeEnd: appt.timeEnd, groupId: appt.groupId, roomId: appt.roomId };
  const mine = slotOf(me, roomRules);
  const choices = open ? roomChoices(rooms, dayAppts, me, roomRules) : [];

  function pick(room: Room | null, joinWith: number | null) {
    start(async () => {
      const res = await assignRoomAction(appt.id, room?.id ?? null, joinWith);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(room ? `${appt.customerName} is in ${room.name}` : `${appt.customerName} has no room now`);
      setOpen(false);
    });
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant={variant} size="sm" className="shrink-0">
          <DoorOpen />
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex max-h-[min(560px,80dvh)] w-[min(400px,calc(100vw-32px))] flex-col gap-2.5 overflow-y-auto">
        <p className="text-[12.5px] leading-snug text-ink-2">
          <span className="font-medium text-ink">{appt.customerName}</span>
          {mine ? ` · ${formatSpan(mine.start, mine.end)}${mine.endAssumed ? " (usual length)" : ""}` : " · no time set"}
        </p>
        <RoomChoiceList choices={choices} mine={mine} selectedRoomId={appt.roomId} pending={pending} onPick={pick} />
        <RuleNote />
        {appt.roomId !== null || appt.room ? (
          <Button variant="ghost" size="sm" className="self-start" disabled={pending} onClick={() => pick(null, null)}>
            Take it out of its room
          </Button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

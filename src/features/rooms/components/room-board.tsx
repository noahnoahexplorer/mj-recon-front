"use client";

import { TriangleAlert, Users } from "lucide-react";
import { useMemo, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Spark, Spinner } from "@/components/ui/misc";
import { useAgent } from "@/features/agent/context";
import { useTreatmentsText } from "@/features/appointments/components/quick-controls";
import type { Appointment } from "@/features/appointments/types";
import { useApp } from "@/features/reference/context";
import { formatDay, formatTime, type IsoDate } from "@/lib/dates";
import { cn, plural } from "@/lib/utils";
import { setGroupAction } from "../actions";
import { buildRoomDay, formatMinutes, formatSpan, rangeWithNow, roomNow, type RoomBlock, type RoomLane } from "../occupancy";
import { AssignRoomButton, PaxLabel, useNowMinutes } from "./room-choices";

const LINE = 50; // height of one line of blocks in a lane, px
const LABEL = 176; // width of the room column, px

function Chip({ tone, count, children }: { tone: "plain" | "ok" | "ink" | "danger" | "warn"; count: number; children: string }) {
  const tones = {
    plain: "bg-surface text-ink-2 shadow-[0_0_0_1px_var(--color-line)]",
    ok: "bg-ok-soft text-ok-ink shadow-[0_0_0_1px_var(--color-ok-line)]",
    ink: "bg-ink text-white",
    danger: "bg-danger-soft text-danger-ink shadow-[0_0_0_1px_var(--color-danger-line)]",
    warn: "bg-warn-soft text-warn-ink shadow-[0_0_0_1px_var(--color-warn-line)]",
  } as const;
  return (
    <span className={cn("inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12.5px]", tones[tone])}>
      <span className="tnum font-semibold">{count}</span>
      {children}
    </span>
  );
}

/**
 * The day by room: one lane per room, the day running left to right. Empty space is free time.
 * A block is one booking, or the people of one group who share the room. Two groups in a room at
 * the same time, or more people than its pax, are drawn in red: saving from the app refuses both,
 * so they only come from the imported sheet.
 */
export function RoomBoard({
  date,
  appointments,
  onOpen,
  canKey,
  pending = false,
}: {
  date: IsoDate;
  appointments: Appointment[];
  onOpen: (id: number) => void;
  canKey: boolean;
  pending?: boolean;
}) {
  const { rooms, roomRules, today, doctorByName } = useApp();
  const agent = useAgent();
  const treatmentsText = useTreatmentsText();
  const now = useNowMinutes(date === today);
  const day = useMemo(() => buildRoomDay(rooms, appointments, roomRules), [rooms, appointments, roomRules]);

  const range = rangeWithNow(day.start, day.end, now);
  const span = range.end - range.start;
  const pct = (minute: number) => `${((minute - range.start) / span) * 100}%`;
  const hours = Array.from({ length: Math.round(span / 60) }, (_, i) => range.start + i * 60);
  const untimed = day.lanes.flatMap((l) => l.untimed);
  const clashes = day.lanes.filter((l) => l.clash);
  const tooFull = day.lanes.filter((l) => l.overPax && !l.clash);
  const free = now === null ? null : day.lanes.filter((l) => roomNow(l, now).state === "free").length;

  const treatments = (a: Appointment) => treatmentsText(a);

  function blockLabel(lane: RoomLane<Appointment>, b: RoomBlock<Appointment>) {
    const time = formatSpan(b.start, b.end);
    if (b.appts.length > 1) {
      return `${time} · one group, ${b.appts.length}${lane.room.pax !== null ? ` of ${lane.room.pax}` : ""} pax`;
    }
    const t = treatments(b.appts[0]);
    return t ? `${time} · ${t}` : time;
  }

  if (rooms.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center px-6 pb-10 text-center text-[13.5px] leading-relaxed text-ink-3">
        No rooms have been set up yet. An admin adds them under Settings, with how many people each one takes.
      </div>
    );
  }

  return (
    <div className={cn("min-h-0 flex-1 overflow-y-auto px-6 pb-6 transition-opacity duration-200", pending && "opacity-55")}>
      <div className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center gap-1.5" aria-live="polite">
          <Chip tone="plain" count={day.lanes.length}>
            {day.lanes.length === 1 ? "room" : "rooms"}
          </Chip>
          {free !== null ? (
            <>
              <Chip tone="ok" count={free}>
                free now
              </Chip>
              <Chip tone="ink" count={day.lanes.length - free}>
                in use
              </Chip>
            </>
          ) : null}
          {clashes.length ? (
            <Chip tone="danger" count={clashes.length}>
              {clashes.length === 1 ? "room with two groups" : "rooms with two groups"}
            </Chip>
          ) : null}
          {tooFull.length ? (
            <Chip tone="danger" count={tooFull.length}>
              over its pax
            </Chip>
          ) : null}
          {day.unassigned.length ? (
            <Chip tone="warn" count={day.unassigned.length}>
              without a room
            </Chip>
          ) : null}
        </div>

        <section aria-label="Rooms through the day" className="overflow-hidden rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--color-line),var(--shadow-md)]">
          <div className="overflow-x-auto">
            <div className="relative min-w-[960px]">
              <div className="flex h-9 items-end pb-1.5">
                <div style={{ width: LABEL }} className="shrink-0 px-4 text-[11px] font-semibold uppercase tracking-wider text-ink-3">
                  Room
                </div>
                <div className="relative h-4 flex-1">
                  {hours.map((h) => (
                    <span key={h} className="tnum absolute pl-1.5 text-[11.5px] leading-4 text-ink-3" style={{ left: pct(h) }}>
                      {formatMinutes(h).replace(":00", "")}
                    </span>
                  ))}
                </div>
              </div>

              {day.lanes.map((lane) => {
                const state = now === null ? null : roomNow(lane, now);
                const count = lane.blocks.reduce((n, b) => n + b.appts.length, 0) + lane.untimed.length;
                return (
                  <div key={lane.room.id} className={cn("flex border-t border-line", (lane.clash || lane.overPax) && "bg-danger-soft/40")}>
                    <div style={{ width: LABEL }} className="flex shrink-0 flex-col justify-center gap-0.5 px-4 py-2">
                      <span className="flex items-baseline gap-1.5">
                        <span className={cn("truncate text-[14px] font-semibold text-ink", !lane.room.active && "text-ink-3")}>{lane.room.name}</span>
                        <PaxLabel room={lane.room} />
                      </span>
                      {lane.clash ? (
                        <span className="flex items-center gap-1 text-[12px] font-medium text-danger-ink">
                          <TriangleAlert className="size-3.5 shrink-0" />
                          Two groups at once
                        </span>
                      ) : lane.overPax ? (
                        <span className="flex items-center gap-1 text-[12px] font-medium text-danger-ink">
                          <TriangleAlert className="size-3.5 shrink-0" />
                          More than {lane.room.pax} pax
                        </span>
                      ) : state?.state === "busy" ? (
                        <span className="flex items-center gap-1.5 text-[12px] text-ink">
                          <span className="size-1.5 rounded-full bg-ink" />
                          In use until {formatMinutes(state.until)}
                        </span>
                      ) : state ? (
                        <span className="flex items-center gap-1.5 text-[12px] text-ok-ink">
                          <span className="size-1.5 rounded-full bg-ok" />
                          {state.until === null ? (count ? "Free for the rest of the day" : "Free all day") : `Free until ${formatMinutes(state.until)}`}
                        </span>
                      ) : (
                        <span className="text-[12px] text-ink-3">{count ? plural(count, "booking") : "Free all day"}</span>
                      )}
                      {!lane.room.active ? <span className="text-[11.5px] text-ink-3">Switched off</span> : null}
                    </div>

                    <div className="relative flex-1" style={{ height: lane.rows * LINE + 8 }}>
                      {hours.map((h) => (
                        <span key={h} aria-hidden className="absolute inset-y-0 w-px bg-line" style={{ left: pct(h) }} />
                      ))}
                      {lane.blocks.map((b) => {
                        const bad = b.clash || b.overPax;
                        const live = now !== null && b.start <= now && now < b.end;
                        const done = b.appts.every((a) => a.status === "done");
                        const column = b.appts[0].listDoctor ?? b.appts[0].doctor;
                        const look = bad
                          ? "bg-danger-soft text-danger-ink shadow-[inset_0_0_0_1.5px_var(--color-danger)]"
                          : live
                            ? "bg-ink text-white shadow-md"
                            : done
                              ? "bg-ink/[0.055] text-ink-2"
                              : "bg-(--hue-soft) text-ink shadow-[inset_0_0_0_1px_var(--hue-line)]";
                        const sub = bad ? "" : live ? "text-white/75" : "text-ink-3";
                        const place = { left: pct(b.start), width: `${((b.end - b.start) / span) * 100}%`, top: 4 + b.row * LINE, height: LINE - 6 };
                        const body = (
                          <>
                            <span className="truncate text-[12.5px] font-semibold leading-tight">
                              {b.appts.map((a) => a.customerName).join(" + ")}
                            </span>
                            <span className={cn("tnum truncate text-[11.5px] leading-tight", sub)}>
                              {done && !bad ? "Done · " : ""}
                              {blockLabel(lane, b)}
                            </span>
                          </>
                        );
                        const shell = cn(
                          "absolute flex min-w-0 flex-col justify-center gap-0.5 overflow-hidden rounded-[10px] px-2.5 text-left transition-[filter,transform] duration-150",
                          look,
                        );
                        return b.appts.length === 1 ? (
                          <button
                            key={b.key}
                            type="button"
                            data-hue={column ? (doctorByName.get(column)?.color ?? "slate") : "slate"}
                            onClick={() => onOpen(b.appts[0].id)}
                            title={`${b.appts[0].customerName} · ${blockLabel(lane, b)}`}
                            className={cn(shell, "mx-px hover:brightness-[0.97] active:scale-[0.99]")}
                            style={place}
                          >
                            {body}
                          </button>
                        ) : (
                          <div
                            key={b.key}
                            role="group"
                            aria-label={`One group in ${lane.room.name}, ${formatSpan(b.start, b.end)}`}
                            data-hue={column ? (doctorByName.get(column)?.color ?? "slate") : "slate"}
                            className={cn(shell, "mx-px")}
                            style={place}
                          >
                            <span className="flex min-w-0 items-center gap-1 text-[12.5px] font-semibold leading-tight">
                              <Users className="size-3.5 shrink-0 opacity-70" />
                              {b.appts.map((a, i) => (
                                <span key={a.id} className="flex min-w-0 items-center gap-1">
                                  {i ? <span className="opacity-60">+</span> : null}
                                  <button type="button" onClick={() => onOpen(a.id)} className="truncate rounded-sm underline-offset-2 hover:underline">
                                    {a.customerName}
                                  </button>
                                </span>
                              ))}
                            </span>
                            <span className={cn("tnum truncate text-[11.5px] leading-tight", sub)}>{blockLabel(lane, b)}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {now !== null ? (
                <div
                  aria-hidden
                  className="pointer-events-none absolute bottom-0 top-2 border-l-2 border-ink"
                  style={{ left: `calc(${LABEL}px + (100% - ${LABEL}px) * ${(now - range.start) / span})` }}
                >
                  <span className="tnum absolute left-0 top-0 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink px-2 text-[10.5px] font-semibold leading-[18px] text-white">
                    Now {formatMinutes(now)}
                  </span>
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line bg-subtle/70 px-4 py-2.5 text-[12px] text-ink-3">
            <Legend className="bg-surface shadow-[inset_0_0_0_1px_var(--color-line-strong)]">Free</Legend>
            <Legend className="bg-(--hue-soft) shadow-[inset_0_0_0_1px_var(--hue-line)]">Booked (the doctor&apos;s colour)</Legend>
            <Legend className="bg-ink">In the room now</Legend>
            <Legend className="bg-ink/[0.09]">Done</Legend>
            <Legend className="bg-danger-soft shadow-[inset_0_0_0_1.5px_var(--color-danger)]">
              {roomRules.oneGroup ? "Two groups at once, or over the pax" : "Over the pax"}
            </Legend>
            <span className="ml-auto">No end time on a booking: {roomRules.defaultMinutes} min is assumed.</span>
          </div>
        </section>

        {clashes.length && canKey ? (
          <Tray title="Two groups in one room" note="These came in from the sheet. Move one of them, or say they came together.">
            {clashes.flatMap((lane) => {
              const bad = lane.blocks.filter((b) => b.clash);
              const pair = bad.length === 2 && bad.every((b) => b.appts.length === 1) ? ([bad[0].appts[0], bad[1].appts[0]] as const) : null;
              return [
                ...bad.flatMap((b) =>
                  b.appts.map((a) => (
                    <TrayRow key={a.id} appt={a} onOpen={onOpen} lead={`${lane.room.name} · ${formatSpan(b.start, b.end)}`} detail={treatments(a)}>
                      <AssignRoomButton appt={a} dayAppts={appointments} label="Move" />
                    </TrayRow>
                  )),
                ),
                pair ? <TogetherRow key={`pair-${lane.room.id}`} a={pair[0]} b={pair[1]} room={lane.room.name} /> : null,
              ];
            })}
          </Tray>
        ) : null}

        {day.unassigned.length ? (
          <Tray
            title="No room yet"
            note={`${plural(day.unassigned.length, "booking")} on ${formatDay(date)} still ${day.unassigned.length === 1 ? "needs" : "need"} a room.`}
            action={
              canKey ? (
                <Button
                  variant="secondary"
                  size="sm"
                  className="ai-frame"
                  onClick={() =>
                    agent.summon({
                      text: `Which rooms are free for the bookings without a room on ${formatDay(date)}? Suggest a room for each.`,
                      submit: true,
                    })
                  }
                >
                  <Spark className="size-3.5" />
                  Ask MJ AI where they fit
                </Button>
              ) : undefined
            }
          >
            {day.unassigned.map((a) => (
              <TrayRow
                key={a.id}
                appt={a}
                onOpen={onOpen}
                lead={a.timeStart ? formatTime(a.timeStart) : a.timeText || "No time"}
                detail={[treatments(a), a.doctor].filter(Boolean).join(" · ")}
                hint={a.room ? `“${a.room}” is not in the room list` : undefined}
              >
                {canKey ? <AssignRoomButton appt={a} dayAppts={appointments} /> : null}
              </TrayRow>
            ))}
          </Tray>
        ) : null}

        {untimed.length ? (
          <Tray title="In a room, no time set" note="Without a start time these cannot be placed on the board or checked against the others.">
            {untimed.map((a) => (
              <TrayRow key={a.id} appt={a} onOpen={onOpen} lead={a.room} detail={[a.timeText, treatments(a)].filter(Boolean).join(" · ")} />
            ))}
          </Tray>
        ) : null}
      </div>
    </div>
  );
}

function Legend({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span data-hue="slate" className="inline-flex items-center gap-1.5">
      <span aria-hidden className={cn("h-3 w-5 rounded-[4px]", className)} />
      {children}
    </span>
  );
}

function Tray({ title, note, action, children }: { title: string; note: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-[18px] bg-surface p-4 shadow-[0_0_0_1px_var(--color-line),var(--shadow-sm)]">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <h2 className="text-[14px] font-semibold text-ink">{title}</h2>
        <p className="min-w-0 flex-1 text-[12.5px] text-ink-3">{note}</p>
        {action}
      </header>
      <ul className="mt-3 grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(360px,1fr))]">{children}</ul>
    </section>
  );
}

function TrayRow({
  appt,
  lead,
  detail,
  hint,
  onOpen,
  children,
}: {
  appt: Appointment;
  lead: string;
  detail: string;
  hint?: string;
  onOpen: (id: number) => void;
  children?: React.ReactNode;
}) {
  return (
    <li className="flex items-center gap-2.5 rounded-xl bg-ink/[0.03] py-1.5 pl-3 pr-1.5">
      <button type="button" onClick={() => onOpen(appt.id)} className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-md py-1 text-left">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="tnum shrink-0 text-[12.5px] font-semibold text-ink">{lead}</span>
          <span className="truncate text-[13px] font-medium text-ink">{appt.customerName}</span>
        </span>
        {detail || hint ? (
          <span className="truncate text-[12px] text-ink-3">
            {detail}
            {hint ? <span className="text-warn-ink">{detail ? " · " : ""}{hint}</span> : null}
          </span>
        ) : null}
      </button>
      {children}
    </li>
  );
}

/** Two single bookings that clash: one tap says they came together, and they share the room as a group. */
function TogetherRow({ a, b, room }: { a: Appointment; b: Appointment; room: string }) {
  const [pending, start] = useTransition();
  return (
    <li className="flex items-center gap-2.5 rounded-xl bg-ink/[0.03] py-1.5 pl-3 pr-1.5">
      <Users className="size-4 shrink-0 text-ink-3" />
      <span className="min-w-0 flex-1 text-[12.5px] leading-snug text-ink-2">
        Did {a.customerName} and {b.customerName} come together?
      </span>
      <Button
        variant="secondary"
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await setGroupAction(b.id, a.id);
            if (res.ok) toast.success(`One group in ${room}`);
            else toast.error(res.error);
          })
        }
      >
        {pending ? <Spinner /> : null}
        Yes, one group
      </Button>
    </li>
  );
}

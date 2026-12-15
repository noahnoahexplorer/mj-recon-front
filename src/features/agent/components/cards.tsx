"use client";

import { ArrowUpRight, ChevronRight } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { useApptSheet } from "@/features/appointments/sheet-context";
import { STATUS_META } from "@/features/appointments/status";
import type { Appointment } from "@/features/appointments/types";
import type { AgentCard, MiniAppt } from "@/features/intake/types";
import { ResultBadge } from "@/features/recon/components/recon-table";
import { RESULT } from "@/features/recon/types";
import { useApp } from "@/features/reference/context";
import { formatDay, formatDayShort, formatRange, formatTime, relativeDayLabel } from "@/lib/dates";
import { cn, plural } from "@/lib/utils";

/** "9:15" over "am": a time that reads at a glance in a narrow column. */
export function TimeMark({ time, className }: { time: string | null; className?: string }) {
  const text = formatTime(time);
  const [clock, suffix] = text ? text.split(" ") : ["", ""];
  return (
    <span className={cn("flex w-11 shrink-0 flex-col items-end leading-none", className)}>
      <span className="tnum text-[13.5px] font-semibold text-ink">{clock || "--"}</span>
      <span className="mt-1 text-[10px] font-medium uppercase tracking-wider text-ink-4">{suffix || "time"}</span>
    </span>
  );
}

/** One appointment as a tappable row: opens its sheet (instantly when the caller has it in `full`). */
export function ApptRow({ appt, showDate = false, full }: { appt: MiniAppt; showDate?: boolean; full?: Appointment }) {
  const sheet = useApptSheet();
  const { doctorByName } = useApp();
  const meta = STATUS_META[appt.status];
  return (
    <button
      type="button"
      onClick={() => sheet.open(full ?? appt.id)}
      className={cn(
        "flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-ink/[0.03] active:bg-ink/[0.05]",
        meta.inactive && "opacity-60",
      )}
    >
      <TimeMark time={appt.time} />
      <span
        data-hue={appt.doctor ? (doctorByName.get(appt.doctor)?.color ?? "slate") : "slate"}
        className="h-9 w-[3px] shrink-0 rounded-full bg-(--hue)"
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium text-ink">{appt.customer || "No name"}</span>
        <span className="mt-0.5 block truncate text-[12.5px] text-ink-3">
          {showDate ? `${formatDayShort(appt.date)} · ` : ""}
          {appt.treatments.length ? appt.treatments.join(", ") : "No treatment"}
          {appt.doctor ? ` · ${appt.doctor}` : ""}
        </span>
      </span>
      {appt.status !== "scheduled" ? <Badge tone={meta.tone}>{meta.label}</Badge> : <ChevronRight className="size-4 shrink-0 text-ink-4" />}
    </button>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl bg-surface shadow-[0_0_0_1px_var(--color-line),var(--shadow-sm)]">
      {children}
    </section>
  );
}

function AppointmentsCard({ card }: { card: Extract<AgentCard, { kind: "appointments" }> }) {
  const { today } = useApp();
  const oneDay = card.from && card.from === card.to ? card.from : null;
  const title = card.label
    ? `“${card.label}”`
    : oneDay
      ? (relativeDayLabel(oneDay, today) ?? formatDay(oneDay))
      : card.from && card.to
        ? formatRange(card.from, card.to)
        : "Appointments";
  const href = oneDay
    ? `/schedule?date=${oneDay}`
    : card.from && card.to
      ? `/appointments?from=${card.from}&to=${card.to}`
      : "/appointments";
  return (
    <Shell>
      <header className="flex items-baseline gap-2 px-3.5 pb-1.5 pt-3">
        <h4 className="text-[13.5px] font-semibold text-ink">{title}</h4>
        <span className="tnum text-[12.5px] text-ink-3">{plural(card.total, "appointment")}</span>
      </header>
      <div className="divide-y divide-line/70">
        {card.items.map((a) => (
          <ApptRow key={a.id} appt={a} showDate={!oneDay} />
        ))}
      </div>
      <Link
        href={href}
        className="flex items-center justify-between gap-2 border-t border-line/70 bg-subtle/60 px-3.5 py-2.5 text-[12.5px] font-medium text-ink-2 hover:text-ink"
      >
        {card.total > card.items.length ? `Showing ${card.items.length} of ${card.total}. See them all` : oneDay ? "Open this day" : "Open the list"}
        <ArrowUpRight className="size-3.5" />
      </Link>
    </Shell>
  );
}

function ReconCard({ card }: { card: Extract<AgentCard, { kind: "recon" }> }) {
  const { counts } = card;
  const toCheck = counts.noDo + counts.notTally + counts.doOnly;
  return (
    <Shell>
      <header className="flex items-baseline gap-2 px-3.5 pb-2 pt-3">
        <h4 className="text-[13.5px] font-semibold text-ink">Reconciliation</h4>
        <span className="tnum text-[12.5px] text-ink-3">{formatRange(card.from, card.to)}</span>
      </header>
      <div className="flex flex-wrap items-center gap-1.5 px-3.5 pb-3">
        <ResultBadge result={RESULT.NO_DO} count={counts.noDo} />
        <ResultBadge result={RESULT.NOT_TALLY} count={counts.notTally} />
        <ResultBadge result={RESULT.DO_ONLY} count={counts.doOnly} />
      </div>
      <p className="tnum px-3.5 pb-3 text-[12.5px] text-ink-3">
        {toCheck} to check · {counts.tally} tally OK · {counts.notChecked} not checked
      </p>
      <Link
        href={`/recon?from=${card.from}&to=${card.to}`}
        className="flex items-center justify-between gap-2 border-t border-line/70 bg-subtle/60 px-3.5 py-2.5 text-[12.5px] font-medium text-ink-2 hover:text-ink"
      >
        Open the reconciliation
        <ArrowUpRight className="size-3.5" />
      </Link>
    </Shell>
  );
}

function RoomsCard({ card }: { card: Extract<AgentCard, { kind: "rooms" }> }) {
  const { today } = useApp();
  return (
    <Shell>
      <header className="flex items-baseline gap-2 px-3.5 pb-2 pt-3">
        <h4 className="text-[13.5px] font-semibold text-ink">Rooms</h4>
        <span className="tnum text-[12.5px] text-ink-3">
          {relativeDayLabel(card.date, today) ?? formatDay(card.date)}
          {card.at ? `, ${formatTime(card.at)}` : ""}
        </span>
      </header>
      <div className="flex flex-wrap items-center gap-1.5 px-3.5 pb-3">
        <Badge tone="outline">{plural(card.rooms, "room")}</Badge>
        {card.free !== null ? <Badge tone="ok">{card.free} free</Badge> : null}
        {card.problems ? <Badge tone="danger">{card.problems} to sort out</Badge> : null}
        {card.unassigned ? <Badge tone="warn">{card.unassigned} without a room</Badge> : null}
      </div>
      <Link
        href={`/schedule?date=${card.date}&by=room`}
        className="flex items-center justify-between gap-2 border-t border-line/70 bg-subtle/60 px-3.5 py-2.5 text-[12.5px] font-medium text-ink-2 hover:text-ink"
      >
        Open the room board
        <ArrowUpRight className="size-3.5" />
      </Link>
    </Shell>
  );
}

/** The data MJ AI looked at, as something to tap rather than only read. */
export function DataCard({ card }: { card: AgentCard }) {
  if (card.kind === "rooms") return <RoomsCard card={card} />;
  return card.kind === "appointments" ? <AppointmentsCard card={card} /> : <ReconCard card={card} />;
}

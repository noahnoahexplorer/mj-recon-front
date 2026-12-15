"use client";

import { CalendarRange, Download, ListFilter, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { Fragment, startTransition, useDeferredValue, useMemo, useOptimistic, useState, useTransition } from "react";
import { toast } from "sonner";

import { RealtimeRefresh } from "@/components/realtime-refresh";
import { HueDot } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/menu";
import { EmptyState, Spark, Spinner } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { can, canSetRemarks } from "@/features/auth/permissions";
import { useApp } from "@/features/reference/context";
import {
  addDays,
  addMonths,
  endOfMonth,
  formatDayFull,
  formatRange,
  formatTime,
  isIsoDate,
  relativeDayLabel,
  startOfMonth,
  startOfWeek,
  type IsoDate,
} from "@/lib/dates";
import { cn, plural } from "@/lib/utils";
import { setStatusAction } from "../actions";
import { STATUS_META } from "../status";
import { APPT_STATUSES, type Appointment, type ApptStatus } from "../types";
import { ApptDrawer } from "./appt-drawer";
import { DoneTick, RemarkCell, StatusMenu } from "./quick-controls";
import { TagChip, TreatmentChip } from "./treatment-chip";

export function AppointmentsView({
  from,
  to,
  appointments,
}: {
  from: IsoDate;
  to: IsoDate;
  appointments: Appointment[];
}) {
  const { user, today, doctors, doctorByName, treatmentByCode } = useApp();
  const canStatus = can(user, "status");
  const canRemark = canSetRemarks(user);
  const router = useRouter();
  const [navigating, startNav] = useTransition();
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const [doctor, setDoctor] = useState("");
  const [status, setStatus] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const [optimistic, applyStatus] = useOptimistic(
    appointments,
    (list, change: { id: number; status: ApptStatus }) =>
      list.map((a) => (a.id === change.id ? { ...a, status: change.status } : a)),
  );

  const filtered = useMemo(() => {
    const q = deferred.trim().toLowerCase();
    return optimistic.filter((a) => {
      if (doctor && a.doctor !== doctor && a.listDoctor !== doctor) return false;
      if (status && a.status !== status) return false;
      if (!q) return true;
      const hay = [
        a.customerName,
        a.altNames.join(" "),
        `#${a.id}`,
        a.agent,
        a.room,
        a.docRefs.join(" "),
        a.memberCode,
        a.items.map((i) => (i.code ? `${treatmentByCode.get(i.code)?.name ?? ""} ${i.code}` : i.raw)).join(" "),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [optimistic, deferred, doctor, status, treatmentByCode]);

  const days = useMemo(() => {
    const map = new Map<IsoDate, Appointment[]>();
    for (const a of filtered) {
      const list = map.get(a.date);
      if (list) list.push(a);
      else map.set(a.date, [a]);
    }
    return [...map.entries()];
  }, [filtered]);

  function changeStatus(id: number, next: ApptStatus) {
    startTransition(async () => {
      applyStatus({ id, status: next });
      const res = await setStatusAction(id, next);
      if (!res.ok) toast.error(res.error);
    });
  }

  const selected = selectedId ? (optimistic.find((a) => a.id === selectedId) ?? null) : null;
  const filtering = !!(query || doctor || status);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <RealtimeRefresh />
      <header className="flex flex-col gap-3 px-4 pb-3 pt-4 sm:px-6 sm:pt-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="min-w-0">
            <h1 className="title text-[30px] text-ink">Appointments</h1>
            <p className="tnum mt-1.5 text-[13.5px] text-ink-3">
              {filtering ? `${filtered.length} of ${plural(optimistic.length, "appointment")}` : plural(optimistic.length, "appointment")}
              {" · "}
              {formatRange(from, to)}
            </p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <PeriodPicker
              from={from}
              to={to}
              today={today}
              pending={navigating}
              onPick={(f, t) => startNav(() => router.push(`/appointments?from=${f}&to=${t}`))}
            />
            <Button asChild variant="secondary">
              <a href={`/api/export/appointments?from=${from}&to=${to}`} download>
                <Download />
                Excel
              </a>
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-[220px] flex-1 sm:max-w-[320px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search customer, treatment, DO no., #id…"
              aria-label="Search appointments"
              className="pl-8 pr-7"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear the search"
                className="absolute right-1.5 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-sm text-ink-3 hover:bg-muted hover:text-ink"
              >
                <X className="size-3.5" />
              </button>
            ) : null}
          </label>
          <Select
            value={doctor}
            onChange={setDoctor}
            options={doctors.map((d) => ({ value: d.name, label: d.name }))}
            placeholder="All doctors"
            emptyLabel="All doctors"
            className="w-[150px]"
          />
          <Select
            value={status}
            onChange={setStatus}
            options={APPT_STATUSES.map((s) => ({ value: s, label: STATUS_META[s].label }))}
            placeholder="Any status"
            emptyLabel="Any status"
            className="w-[140px]"
          />
        </div>
      </header>

      {filtered.length === 0 ? (
        <div className={cn("flex flex-1 items-center justify-center", navigating && "opacity-55")}>
          <EmptyState icon={<ListFilter />} title={filtering ? "No appointments match" : "No appointments in this period"}>
            {filtering ? "Clear the search or filters, or widen the period." : "Choose another period, or book one from the schedule."}
          </EmptyState>
        </div>
      ) : (
        <div className={cn("min-h-0 flex-1 overflow-auto border-t border-line transition-opacity", navigating && "opacity-55")}>
          <table className="w-full min-w-[1180px] border-separate border-spacing-0 text-[12.5px]">
            <thead className="sticky top-0 z-10 bg-surface">
              <tr className="text-left text-[11px] font-medium text-ink-3">
                {["Done", "Time", "Customer", "Treatments", "Doctor", "Room", "Status", "Remarks", "DO no.", "#"].map((h) => (
                  <th key={h} scope="col" className="border-b border-line px-3 py-1.5 font-medium first:pl-4 sm:first:pl-6">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map(([day, list]) => (
                <Fragment key={day}>
                  <tr>
                    <th
                      colSpan={10}
                      scope="colgroup"
                      className="sticky top-[29px] z-[5] border-b border-line bg-subtle px-3 py-1.5 text-left text-[12px] font-semibold text-ink first:pl-4 sm:first:pl-6"
                    >
                      {formatDayFull(day)}
                      {relativeDayLabel(day, today) ? (
                        <span className="ml-2 font-medium text-accent-ink">{relativeDayLabel(day, today)}</span>
                      ) : null}
                      <span className="tnum ml-2 font-normal text-ink-3">{list.length}</span>
                    </th>
                  </tr>
                  {list.map((a) => {
                    const meta = STATUS_META[a.status];
                    const col = a.listDoctor ?? a.doctor;
                    return (
                      <tr
                        key={a.id}
                        onClick={() => setSelectedId(a.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedId(a.id);
                          }
                        }}
                        tabIndex={0}
                        className={cn(
                          "group cursor-pointer outline-none [&>td]:border-b [&>td]:border-line/70 [&>td]:px-3 [&>td]:py-2 [&>td]:align-top hover:[&>td]:bg-subtle focus-visible:[&>td]:bg-accent-soft/60",
                          meta.inactive && "[&>td]:text-ink-3",
                        )}
                      >
                        <td className="w-12 !py-0.5 !align-middle first:pl-3 sm:first:pl-5">
                          <DoneTick appt={a} canStatus={canStatus} onStatus={changeStatus} />
                        </td>
                        <td className="tnum whitespace-nowrap font-mono text-[12px] font-semibold text-ink">
                          {a.timeStart ? formatTime(a.timeStart) : <span className="font-normal text-ink-4">{a.timeText || "none"}</span>}
                        </td>
                        <td className="min-w-[180px]">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className={cn("font-medium text-ink", a.status === "cancelled" && "line-through decoration-ink-4")}>
                              {a.customerName}
                            </span>
                            {a.tags.map((t) => (
                              <TagChip key={t} tag={t} />
                            ))}
                            {a.createdVia === "ai" ? <Spark className="size-3" /> : null}
                          </span>
                          {a.agent ? <span className="block text-[11.5px] text-ink-3">via {a.agent}</span> : null}
                        </td>
                        <td className="min-w-[200px]">
                          <span className="flex flex-wrap gap-1">
                            {a.items.map((it) => (
                              <TreatmentChip key={it.id} item={it} />
                            ))}
                            {a.items.length === 0 ? <span className="text-ink-4">none</span> : null}
                          </span>
                        </td>
                        <td className="whitespace-nowrap">
                          {col ? (
                            <span data-hue={doctorByName.get(col)?.color ?? "slate"} className="inline-flex items-center gap-1.5 text-ink-2">
                              <HueDot className="size-1.5" />
                              {col}
                              {a.doctor && a.doctor !== col ? <span className="text-ink-3">({a.doctor})</span> : null}
                            </span>
                          ) : (
                            <span className="text-ink-4">none</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap text-ink-2">{a.room}</td>
                        <td className="!py-1 !align-middle">
                          <StatusMenu appt={a} canStatus={canStatus} onStatus={changeStatus} />
                        </td>
                        <td className="min-w-[200px] max-w-[320px] !py-1 !align-middle">
                          <RemarkCell key={a.remarks} appt={a} canRemark={canRemark} />
                        </td>
                        <td className="whitespace-nowrap font-mono text-[11.5px] text-ink-2">
                          {a.docRefs.map((r) => (
                            <span key={r} className="block">
                              {r}
                            </span>
                          ))}
                        </td>
                        <td className="tnum font-mono text-[11.5px] text-ink-3">#{a.id}</td>
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ApptDrawer appt={selected} onClose={() => setSelectedId(null)} onStatus={changeStatus} />
    </div>
  );
}

function PeriodPicker({
  from,
  to,
  today,
  onPick,
  pending,
}: {
  from: IsoDate;
  to: IsoDate;
  today: IsoDate;
  onPick: (from: IsoDate, to: IsoDate) => void;
  pending: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [a, setA] = useState(from);
  const [b, setB] = useState(to);
  const week = startOfWeek(today);
  const presets: { label: string; from: IsoDate; to: IsoDate }[] = [
    { label: "This week", from: week, to: addDays(week, 6) },
    { label: "Next week", from: addDays(week, 7), to: addDays(week, 13) },
    { label: "This month", from: startOfMonth(today), to: endOfMonth(today) },
    { label: "Next month", from: startOfMonth(addMonths(today, 1)), to: endOfMonth(addMonths(today, 1)) },
    { label: "Last month", from: startOfMonth(addMonths(today, -1)), to: endOfMonth(addMonths(today, -1)) },
  ];
  const valid = isIsoDate(a) && isIsoDate(b) && a <= b;
  const pick = (f: IsoDate, t: IsoDate) => {
    setOpen(false);
    onPick(f, t);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setA(from);
          setB(to);
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="secondary" aria-label={`Period: ${formatRange(from, to)}. Change it`}>
          {pending ? <Spinner /> : <CalendarRange />}
          <span className="tnum">{formatRange(from, to)}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[292px] mobile:w-[min(342px,calc(100vw-32px))]">
        <div className="flex flex-col gap-1">
          {presets.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => pick(p.from, p.to)}
              className={cn(
                "flex items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-muted",
                p.from === from && p.to === to && "bg-muted font-medium",
              )}
            >
              <span>{p.label}</span>
              <span className="tnum text-[12px] text-ink-3">{formatRange(p.from, p.to)}</span>
            </button>
          ))}
        </div>
        <div className="my-2.5 h-px bg-line" />
        <div className="grid grid-cols-2 gap-2">
          <Field label="From" htmlFor="appts-from">
            <Input id="appts-from" type="date" value={a} max={b} onChange={(e) => setA(e.target.value)} className="mobile:px-2.5" />
          </Field>
          <Field label="To" htmlFor="appts-to">
            <Input id="appts-to" type="date" value={b} min={a} onChange={(e) => setB(e.target.value)} className="mobile:px-2.5" />
          </Field>
        </div>
        <Button variant="primary" className="mt-2.5 w-full" disabled={!valid} onClick={() => pick(a, b)}>
          Show these dates
        </Button>
      </PopoverContent>
    </Popover>
  );
}

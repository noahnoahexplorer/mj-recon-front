"use client";

import { Check, CircleAlert, DoorOpen, MoreHorizontal, Stethoscope, UserRound } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuCheckItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  Tooltip,
} from "@/components/ui/menu";
import { Spark } from "@/components/ui/misc";
import { useApp } from "@/features/reference/context";
import { formatTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { STATUS_META } from "../status";
import { APPT_STATUSES, type Appointment, type ApptStatus } from "../types";
import { TagChip, TreatmentChip } from "./treatment-chip";

/**
 * One booking on a board. The coloured edge is the doctor list it sits under, the time leads, and
 * the treatments are chips. Click to open it; the menu changes its status without opening.
 */
export function ApptCard({
  appt,
  onOpen,
  onStatus,
  canStatus,
  highlighted = false,
  columnDoctor,
  compact = false,
  showDoctor = false,
}: {
  appt: Appointment;
  onOpen: (id: number) => void;
  onStatus?: (id: number, status: ApptStatus) => void;
  canStatus: boolean;
  /** Just created: draw attention once. */
  highlighted?: boolean;
  /** The board column this card sits in; the attending doctor is shown only when different. */
  columnDoctor?: string | null;
  compact?: boolean;
  /** Week and list views are not grouped by doctor, so the card names the doctor itself. */
  showDoctor?: boolean;
}) {
  const { doctorByName } = useApp();
  const listDoctor = appt.listDoctor ?? appt.doctor;
  const meta = STATUS_META[appt.status];
  const inactive = meta.inactive;
  const attending = appt.doctor && columnDoctor !== undefined && appt.doctor !== columnDoctor ? appt.doctor : null;

  return (
    <div
      data-hue={listDoctor ? (doctorByName.get(listDoctor)?.color ?? "slate") : "slate"}
      className={cn(
        "group/card relative rounded-[14px] bg-surface text-left shadow-[0_0_0_1px_var(--color-line),var(--shadow-xs)]",
        "transition-[box-shadow,transform,opacity] duration-200 hover:-translate-y-px hover:shadow-[0_0_0_1px_var(--color-line-strong),var(--shadow-md)]",
        inactive && "opacity-60 hover:opacity-100",
        highlighted && "animate-flash",
      )}
    >
      <button
        type="button"
        onClick={() => onOpen(appt.id)}
        className="flex w-full items-stretch gap-2.5 rounded-[14px] p-2.5 text-left outline-offset-0"
        aria-label={`${appt.customerName}, ${formatTime(appt.timeStart) || "no time"}, ${meta.label}`}
      >
        <span className="w-[3px] shrink-0 rounded-full bg-(--hue)" />
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="flex w-full items-center gap-2 pr-6">
            <span className={cn("tnum text-[12.5px] font-semibold", appt.timeStart ? "text-ink" : "text-ink-4")}>
              {appt.timeStart ? formatTime(appt.timeStart) : appt.timeText || "No time"}
            </span>
            {showDoctor && listDoctor ? (
              <span className="min-w-0 truncate text-[12px] font-medium text-(--hue-ink)">{listDoctor}</span>
            ) : null}
            {appt.room && !(showDoctor && compact) ? (
              <span className="inline-flex shrink-0 items-center gap-1 text-[12px] text-ink-3">
                <DoorOpen className="size-3" />
                {appt.room}
              </span>
            ) : null}
            <span className="ml-auto flex items-center gap-1">
              {compact && appt.status !== "scheduled" ? <Badge tone={meta.tone}>{meta.label}</Badge> : null}
              {appt.createdVia === "ai" ? (
                <Tooltip label="Read by MJ AI, confirmed by staff">
                  <span className="inline-flex">
                    <Spark className="size-3" />
                  </span>
                </Tooltip>
              ) : null}
              {appt.needsReview ? (
                <Tooltip label={appt.reviewNotes.join(" · ") || "Needs a look"}>
                  <span className="inline-flex text-warn">
                    <CircleAlert className="size-3.5" />
                  </span>
                </Tooltip>
              ) : null}
            </span>
          </span>

          <span className="flex w-full items-start gap-1.5">
            <span
              className={cn(
                "min-w-0 flex-1 text-[14px] font-semibold leading-snug tracking-[-0.012em] text-ink [overflow-wrap:anywhere]",
                appt.status === "cancelled" && "line-through decoration-ink-4",
              )}
            >
              {appt.customerName}
            </span>
            {appt.tags.map((t) => (
              <TagChip key={t} tag={t} />
            ))}
          </span>

          {appt.items.length ? (
            <span className="flex flex-wrap gap-1">
              {appt.items.map((it) => (
                <TreatmentChip key={it.id} item={it} />
              ))}
            </span>
          ) : (
            <span className="text-[12px] text-ink-4">No treatment recorded</span>
          )}

          {!compact && (attending || appt.agent || appt.status !== "scheduled") ? (
            <span className="flex w-full flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-ink-3">
              {appt.status !== "scheduled" ? (
                <Badge tone={meta.tone}>
                  {appt.status === "done" ? <Check /> : null}
                  {meta.label}
                </Badge>
              ) : null}
              {attending ? (
                <span className="inline-flex items-center gap-1">
                  <Stethoscope className="size-3" />
                  {attending}
                </span>
              ) : null}
              {appt.agent ? (
                <span className="inline-flex min-w-0 items-center gap-1">
                  <UserRound className="size-3 shrink-0" />
                  <span className="truncate">{appt.agent}</span>
                </span>
              ) : null}
            </span>
          ) : null}
        </span>
      </button>

      {canStatus && onStatus ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`Change status of ${appt.customerName}`}
              className="absolute right-1.5 top-1.5 inline-flex size-6 items-center justify-center rounded-md text-ink-3 opacity-0 transition-opacity hover:bg-ink/[0.06] hover:text-ink focus-visible:opacity-100 group-hover/card:opacity-100 data-[state=open]:bg-ink/[0.06] data-[state=open]:opacity-100"
            >
              <MoreHorizontal className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuLabel>Status</DropdownMenuLabel>
            {APPT_STATUSES.map((s) => (
              <DropdownMenuCheckItem key={s} checked={appt.status === s} onSelect={() => onStatus(appt.id, s)}>
                {STATUS_META[s].label}
              </DropdownMenuCheckItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}

"use client";

import { ArrowUpRight, Ban, Check, ChevronDown, RotateCcw } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckItem, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/menu";
import { Spinner } from "@/components/ui/misc";
import { useApp } from "@/features/reference/context";
import { formatSpan, slotOf } from "@/features/rooms/occupancy";
import type { RoomRules } from "@/features/rooms/types";
import { formatTime } from "@/lib/dates";
import { friendlyName } from "@/lib/format";
import { cn } from "@/lib/utils";
import { setRemarksAction } from "../actions";
import { sessionLabel } from "../draft";
import { STATUS_META } from "../status";
import { APPT_STATUSES, type Appointment, type ApptStatus } from "../types";

/**
 * The few things done to a booking many times a day, wherever bookings are listed: tick it done,
 * give it another status, add a remark. Everything else stays in the full booking.
 */

const TICK = {
  sm: { hit: "size-7", dot: "size-[18px]", icon: "size-[11px]" },
  md: { hit: "size-8", dot: "size-5", icon: "size-3" },
  lg: { hit: "size-11", dot: "size-6", icon: "size-3.5" },
} as const;

/**
 * The circle in front of a booking. Empty = still to do; tick it and the booking is done; tick
 * again to take it back. A booking that did not happen shows that instead, and cannot be ticked.
 */
export function DoneTick({
  appt,
  size = "md",
  canStatus,
  onStatus,
}: {
  appt: Pick<Appointment, "id" | "customerName" | "status">;
  size?: keyof typeof TICK;
  canStatus: boolean;
  onStatus: (id: number, status: ApptStatus) => void;
}) {
  const s = TICK[size];
  const meta = STATUS_META[appt.status];
  if (meta.inactive) {
    return (
      <span className={cn("inline-flex shrink-0 items-center justify-center text-danger-ink", s.hit)} title={meta.label}>
        <Ban className={s.dot} strokeWidth={2} aria-label={meta.label} />
      </span>
    );
  }
  const done = appt.status === "done";
  return (
    <button
      type="button"
      aria-pressed={done}
      aria-label={done ? `${appt.customerName} is done. Untick to take it back` : `Mark ${appt.customerName} done`}
      title={done ? "Done. Click to take it back" : "Mark done"}
      disabled={!canStatus}
      // Inside a row that opens the booking when clicked: the tick is its own action.
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onStatus(appt.id, done ? "scheduled" : "done");
      }}
      className={cn("group/tick inline-flex shrink-0 items-center justify-center rounded-full outline-offset-0 disabled:cursor-default", s.hit)}
    >
      <span
        className={cn(
          "inline-flex items-center justify-center rounded-full transition-[background-color,border-color,transform] duration-200 group-active/tick:scale-90",
          s.dot,
          done
            ? "bg-[oklch(0.52_0.13_158)] text-white"
            : "border-2 border-ink-3 bg-surface text-transparent group-hover/tick:border-ink group-hover/tick:text-ink-4 group-disabled/tick:border-ink-4 group-disabled/tick:text-transparent",
        )}
      >
        <Check className={s.icon} strokeWidth={3.4} />
      </span>
    </button>
  );
}

const STATUS_TEXT: Record<ApptStatus, string> = {
  scheduled: "text-ink",
  done: "text-ok-ink",
  no_show: "text-danger-ink",
  cancelled: "text-ink-2",
  postponed: "text-warn-ink",
};

/** A booking's status as a small menu: for the statuses a tick cannot say. */
export function StatusMenu({
  appt,
  canStatus,
  onStatus,
}: {
  appt: Pick<Appointment, "id" | "customerName" | "status">;
  canStatus: boolean;
  onStatus: (id: number, status: ApptStatus) => void;
}) {
  const meta = STATUS_META[appt.status];
  if (!canStatus) return <span className={cn("text-[13px] font-medium", STATUS_TEXT[appt.status])}>{meta.label}</span>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          aria-label={`Status of ${appt.customerName}: ${meta.label}. Change it`}
          className={cn(
            "inline-flex h-7.5 items-center gap-1 rounded-lg px-2 text-[13px] font-medium transition-colors hover:bg-ink/[0.055] data-[state=open]:bg-ink/[0.055]",
            "shadow-[inset_0_0_0_1px_var(--color-line)] mobile:h-9",
            STATUS_TEXT[appt.status],
          )}
        >
          {meta.label}
          <ChevronDown className="size-3.5 text-ink-3" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        {APPT_STATUSES.map((s) => (
          <DropdownMenuCheckItem key={s} checked={appt.status === s} onSelect={() => (appt.status === s ? null : onStatus(appt.id, s))}>
            {STATUS_META[s].label}
          </DropdownMenuCheckItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function useSaveRemark(appt: Pick<Appointment, "id">, onSaved?: () => void) {
  const [pending, start] = useTransition();
  const save = (text: string) =>
    start(async () => {
      const res = await setRemarksAction(appt.id, text);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(text.trim() ? "Remark saved" : "Remark removed");
      onSaved?.();
    });
  return { pending, save };
}

/**
 * The remark of a booking in one line of a list: click it and type. Enter saves, Esc puts it back.
 */
export function RemarkCell({ appt, canRemark }: { appt: Pick<Appointment, "id" | "customerName" | "remarks">; canRemark: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const { pending, save } = useSaveRemark(appt, () => setDraft(null));

  if (draft === null) {
    if (!canRemark) return <span className="block truncate text-ink-2">{appt.remarks}</span>;
    return (
      <button
        type="button"
        onKeyDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          setDraft(appt.remarks);
        }}
        title={appt.remarks || undefined}
        aria-label={appt.remarks ? `Remark of ${appt.customerName}: ${appt.remarks}. Change it` : `Add a remark for ${appt.customerName}`}
        className={cn(
          // As wide as its words (up to the cell), so the hover highlight is a small chip and not a bar across the row.
          "block h-7.5 max-w-full truncate rounded-lg px-2 text-left text-[13px] transition-colors hover:bg-ink/[0.055] mobile:h-9",
          appt.remarks ? "text-ink-2" : "text-ink-4 hover:text-ink-2",
        )}
      >
        {appt.remarks || "Add a remark"}
      </button>
    );
  }

  const changed = draft.trim() !== appt.remarks.trim();
  return (
    <span className="flex min-w-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <input
        autoFocus
        value={draft}
        maxLength={1000}
        disabled={pending}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (changed) save(draft);
            else setDraft(null);
          } else if (e.key === "Escape") {
            setDraft(null);
          }
        }}
        onBlur={() => (changed ? null : setDraft(null))}
        aria-label={`Remark for ${appt.customerName}`}
        placeholder="Type a remark, then Enter"
        className="h-7.5 min-w-0 flex-1 rounded-lg bg-surface px-2 text-[13px] text-ink shadow-[inset_0_0_0_2px_var(--color-ink)] outline-none placeholder:text-ink-4 mobile:h-9 mobile:text-[16px]"
      />
      <Button variant="primary" size="xs" disabled={pending || !changed} onClick={() => save(draft)} className="h-7.5 mobile:h-9">
        {pending ? <Spinner /> : null}
        Save
      </Button>
    </span>
  );
}

/** The remark of a booking as a small text box with its own Save (the quick panel, the booking). */
export function RemarksEditor({
  appt,
  canRemark,
  onSaved,
  rows = 2,
}: {
  appt: Pick<Appointment, "id" | "customerName" | "remarks">;
  canRemark: boolean;
  onSaved?: () => void;
  rows?: number;
}) {
  const [text, setText] = useState(appt.remarks);
  const { pending, save } = useSaveRemark(appt, onSaved);
  const changed = text.trim() !== appt.remarks.trim();

  if (!canRemark) {
    return appt.remarks ? <p className="text-[13px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{appt.remarks}</p> : null;
  }
  return (
    <div className="flex flex-col gap-2">
      <textarea
        value={text}
        rows={rows}
        maxLength={1000}
        disabled={pending}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && changed) {
            e.preventDefault();
            save(text);
          }
        }}
        aria-label={`Remarks for ${appt.customerName}`}
        placeholder="Add a remark: “came 10 min late”, “prepare refreshment”…"
        className="w-full resize-none rounded-xl border border-line bg-surface px-3 py-2 text-[13.5px] leading-relaxed text-ink shadow-xs outline-none transition-[border-color,box-shadow] duration-200 placeholder:text-ink-3 hover:border-line-strong focus:border-accent/55 focus:ring-4 focus:ring-accent/12 mobile:text-[16px]"
      />
      {changed ? (
        <div className="flex items-center gap-2">
          <Button variant="primary" size="sm" disabled={pending} onClick={() => save(text)}>
            {pending ? <Spinner /> : null}
            Save remark
          </Button>
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => setText(appt.remarks)}>
            Cancel
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * A booking's treatments as one line of text, the way the chips name them: "Antioxidant IV + NAD+ 3/6".
 * For thin rows and blocks, where chips would not fit.
 */
export function useTreatmentsText() {
  const { treatmentByCode } = useApp();
  return (appt: Pick<Appointment, "items">, separator = " + ") =>
    appt.items
      .map((i) => {
        const name = i.code ? friendlyName(treatmentByCode.get(i.code)?.name ?? i.code) : i.raw;
        const session = sessionLabel(i);
        return session ? `${name} ${session}` : name;
      })
      .filter(Boolean)
      .join(separator);
}

/** "1:30 – 3:00 pm" when the booking has an end, "1:30 pm" when it does not, or the time as typed. */
export function timeLabel(appt: Pick<Appointment, "timeStart" | "timeEnd" | "timeText">, rules: RoomRules): string {
  const slot = slotOf(appt, rules);
  if (!slot) return appt.timeText || "No time";
  return slot.endAssumed ? formatTime(appt.timeStart) : formatSpan(slot.start, slot.end);
}

/**
 * What opens when a booking on the timeline is clicked: its status in one tap, its remark, and
 * the way into the full booking. Nothing else.
 */
export function QuickPanel({
  appt,
  rules,
  canStatus,
  canRemark,
  onStatus,
  onOpenFull,
  onClose,
}: {
  appt: Appointment;
  rules: RoomRules;
  canStatus: boolean;
  canRemark: boolean;
  onStatus: (id: number, status: ApptStatus) => void;
  onOpenFull: () => void;
  onClose: () => void;
}) {
  const treatmentsText = useTreatmentsText();
  const set = (status: ApptStatus) => {
    onStatus(appt.id, status);
    onClose();
  };
  const facts = [
    timeLabel(appt, rules),
    treatmentsText(appt),
    appt.room || "No room yet",
    appt.doctor ?? appt.listDoctor ?? "",
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-[15.5px] font-semibold leading-snug tracking-[-0.015em] text-ink [overflow-wrap:anywhere]">{appt.customerName}</p>
        <p className="mt-0.5 text-[12.5px] leading-snug text-ink-3">{facts.join(" · ")}</p>
      </div>

      {canStatus ? (
        <div className="flex flex-col gap-1.5">
          {appt.status === "done" ? (
            <Button variant="secondary" size="lg" onClick={() => set("scheduled")}>
              <RotateCcw />
              Not done yet: back to scheduled
            </Button>
          ) : (
            <Button variant="primary" size="lg" onClick={() => set("done")}>
              <Check strokeWidth={2.6} />
              Done
            </Button>
          )}
          <div className="grid grid-cols-3 gap-1.5">
            {(["no_show", "postponed", "cancelled"] as const).map((s) => (
              <Button
                key={s}
                variant={appt.status === s ? "subtle" : "secondary"}
                aria-pressed={appt.status === s}
                onClick={() => set(appt.status === s ? "scheduled" : s)}
                className={cn("px-0", appt.status === s && "shadow-[inset_0_0_0_1.5px_var(--color-ink)]")}
              >
                {STATUS_META[s].label}
              </Button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] font-medium text-ink-2">Remarks</span>
        <RemarksEditor key={appt.remarks} appt={appt} canRemark={canRemark} />
        {!canRemark && !appt.remarks ? <p className="text-[12.5px] text-ink-3">None.</p> : null}
      </div>

      <Button
        variant="ghost"
        size="sm"
        className="-mx-1.5 self-start"
        onClick={() => {
          onClose();
          onOpenFull();
        }}
      >
        Open full booking
        <ArrowUpRight />
      </Button>
    </div>
  );
}

"use client";

import {
  CalendarDays,
  ChevronUp,
  Clock,
  DoorOpen,
  FileText,
  Fingerprint,
  Pencil,
  Stethoscope,
  Trash2,
  TriangleAlert,
  UserRound,
} from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/menu";
import { ApptForm } from "@/features/appointments/components/appt-form";
import { TagChip, TreatmentChip } from "@/features/appointments/components/treatment-chip";
import { draftBlockers, finalizeDraft } from "@/features/appointments/draft";
import { STATUS_META } from "@/features/appointments/status";
import type { ApptDraft } from "@/features/appointments/types";
import { useApp } from "@/features/reference/context";
import { addDays, formatDay, formatTime, formatWeekday, relativeDayLabel } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

function QuickPick({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-6 rounded-full border border-line bg-surface px-2.5 text-[12px] font-medium text-ink-2 shadow-xs transition-colors hover:border-ink-3 hover:text-ink"
    >
      {children}
    </button>
  );
}

/**
 * One appointment Claude read from the message (or a blank one for manual entry), shown the way
 * it will be saved. Gaps that block saving (date, doctor, name) get one-tap fixes; everything else
 * is editable by opening the form.
 */
export function DraftCard({
  draft,
  index,
  total,
  onChange,
  onRemove,
  defaultOpen = false,
}: {
  draft: ApptDraft;
  index: number;
  total: number;
  onChange: (next: ApptDraft) => void;
  onRemove: () => void;
  defaultOpen?: boolean;
}) {
  const { today, doctors } = useApp();
  const [open, setOpen] = useState(defaultOpen);
  const blockers = draftBlockers(draft);
  const set = (patch: Partial<ApptDraft>) => onChange(finalizeDraft({ ...draft, ...patch }));
  const quickDays = [today, addDays(today, 1), addDays(today, 2)];
  const hasName = draft.customerName.trim() && draft.customerName !== "(no name)";

  return (
    <article
      className={cn(
        "animate-rise-in rounded-2xl bg-surface transition-shadow",
        blockers.length
          ? "shadow-[0_0_0_1.5px_var(--color-warn-line),var(--shadow-sm)]"
          : "shadow-[0_0_0_1px_var(--color-line),var(--shadow-sm)]",
      )}
      style={{ animationDelay: `${Math.min(index, 6) * 45}ms` }}
    >
      <div className="flex items-start gap-3 p-3.5">
        {total > 1 ? (
          <span className="tnum mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-semibold text-ink-2">
            {index + 1}
          </span>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex items-start gap-2">
            <h3
              className={cn(
                "min-w-0 flex-1 text-[15px] font-semibold leading-snug tracking-[-0.015em] [overflow-wrap:anywhere]",
                hasName ? "text-ink" : "text-danger-ink",
              )}
            >
              {hasName ? draft.customerName : "No customer name"}
              {hasName && draft.altNames.length ? (
                <span className="ml-1.5 text-[12px] font-normal text-ink-3">@ {draft.altNames.join(" @ ")}</span>
              ) : null}
            </h3>
            {draft.tags.map((t) => (
              <TagChip key={t} tag={t} />
            ))}
            {draft.status !== "scheduled" ? (
              <Badge tone={STATUS_META[draft.status].tone}>{STATUS_META[draft.status].label}</Badge>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[13px] text-ink-2">
            {draft.date ? (
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="size-3.5 text-ink-3" />
                {relativeDayLabel(draft.date, today) ? `${relativeDayLabel(draft.date, today)}, ` : ""}
                {formatDay(draft.date)}
                {draft.dateAssumed ? (
                  <Tooltip label="The message had no date, so the day you were viewing was used.">
                    <span className="rounded-full bg-muted px-1.5 text-[11px] text-ink-3">assumed</span>
                  </Tooltip>
                ) : null}
              </span>
            ) : null}
            {draft.timeStart || draft.timeText ? (
              <span className="inline-flex items-center gap-1.5">
                <Clock className="size-3.5 text-ink-3" />
                {draft.timeStart ? formatTime(draft.timeStart) : draft.timeText}
              </span>
            ) : null}
            {draft.doctor ? (
              <span className="inline-flex items-center gap-1.5">
                <Stethoscope className="size-3.5 text-ink-3" />
                {draft.doctor}
              </span>
            ) : null}
            {draft.room ? (
              <span className="inline-flex items-center gap-1.5">
                <DoorOpen className="size-3.5 text-ink-3" />
                {draft.room}
              </span>
            ) : null}
            {draft.agent ? (
              <span className="inline-flex items-center gap-1.5">
                <UserRound className="size-3.5 text-ink-3" />
                {draft.agent}
              </span>
            ) : null}
          </div>

          {/* With no treatment the "please check" note below already says so. */}
          {draft.items.length ? (
            <div className="flex flex-wrap gap-1.5">
              {draft.items.map((it, i) => (
                <TreatmentChip key={`${it.code ?? it.raw}-${i}`} item={it} size="md" />
              ))}
            </div>
          ) : null}

          {draft.docRefs.length || draft.nricMasked || draft.nric || draft.remarks || draft.packageText ? (
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[12px] text-ink-3">
              {draft.docRefs.map((r) => (
                <span key={r} className="inline-flex items-center gap-1 font-mono text-[11.5px] text-ink-2">
                  <FileText className="size-3 text-ink-3" />
                  {r}
                </span>
              ))}
              {draft.nricMasked || draft.nric ? (
                <span className="inline-flex items-center gap-1 font-mono text-[11.5px]">
                  <Fingerprint className="size-3" />
                  {draft.nricMasked || "NRIC entered"}
                </span>
              ) : null}
              {draft.packageText ? <span className="max-w-full truncate">Package: {draft.packageText}</span> : null}
              {draft.remarks ? <span className="max-w-full truncate">“{draft.remarks}”</span> : null}
            </div>
          ) : null}

          {!open && !draft.date ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] font-medium text-warn-ink">Which day?</span>
              {quickDays.map((d, i) => (
                <QuickPick key={d} onClick={() => set({ date: d, dateAssumed: false })}>
                  {i === 0 ? "Today" : i === 1 ? "Tomorrow" : `${formatWeekday(d)} ${Number(d.slice(8))}`}
                </QuickPick>
              ))}
              <QuickPick onClick={() => setOpen(true)}>Other…</QuickPick>
            </div>
          ) : null}
          {!open && !draft.doctor ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] font-medium text-warn-ink">Which doctor?</span>
              {doctors
                .filter((d) => d.active)
                .map((d) => (
                  <QuickPick key={d.id} onClick={() => set({ doctor: d.name, listDoctor: d.name })}>
                    {d.name}
                  </QuickPick>
                ))}
            </div>
          ) : null}

          {draft.reviewNotes.length ? (
            <ul className="flex flex-col gap-0.5 rounded-xl bg-warn-soft px-3 py-2 text-[12.5px] leading-snug text-warn-ink">
              {draft.reviewNotes.map((n) => (
                <li key={n} className="flex items-start gap-1.5">
                  <TriangleAlert className="mt-0.5 size-3 shrink-0" />
                  {n.replace(/^AI note:\s*/, "MJ AI: ")}
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <Tooltip label={open ? "Close the form" : "Edit the details"}>
            <Button variant="ghost" size="icon-sm" onClick={() => setOpen((v) => !v)} aria-label="Edit this appointment">
              {open ? <ChevronUp /> : <Pencil />}
            </Button>
          </Tooltip>
          <Tooltip label="Remove from this batch">
            <Button variant="ghost" size="icon-sm" onClick={onRemove} aria-label="Remove this appointment">
              <Trash2 />
            </Button>
          </Tooltip>
        </div>
      </div>

      {open ? (
        <div className="rounded-b-2xl border-t border-line bg-subtle/60 p-3.5">
          <ApptForm value={draft} onChange={(next) => onChange({ ...next, dateAssumed: false })} missing={blockers} />
        </div>
      ) : null}
    </article>
  );
}

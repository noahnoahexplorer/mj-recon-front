"use client";

import { X } from "lucide-react";
import { useId } from "react";

import { Field, Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { TagInput } from "@/components/ui/tag-input";
import { useApp } from "@/features/reference/context";
import { RoomPickerField } from "@/features/rooms/components/room-choices";
import { formatTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { finalizeDraft } from "../draft";
import { STATUS_META } from "../status";
import { APPT_STATUSES, TAGS, type ApptDraft, type ApptDraftItem, type ApptStatus } from "../types";
import { TreatmentPicker } from "./treatment-picker";
import { TreatmentChip } from "./treatment-chip";

/**
 * The one appointment form: used for AI drafts, manual entry and editing. It is controlled; every
 * change runs through `finalizeDraft` so the "please check" notes stay in sync with the fields.
 */
export function ApptForm({
  value,
  onChange,
  showStatus = false,
  missing = [],
}: {
  value: ApptDraft;
  onChange: (next: ApptDraft) => void;
  /** Editing an existing appointment: offer the status too. */
  showStatus?: boolean;
  /** Field names to mark as required-and-empty ("date", "doctor", "customer name"). */
  missing?: string[];
}) {
  const { doctors, roomRules } = useApp();
  const endsBeforeStart = !!value.timeStart && !!value.timeEnd && value.timeEnd <= value.timeStart;
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const set = (patch: Partial<ApptDraft>) => onChange(finalizeDraft({ ...value, ...patch }));

  const doctorOptions = doctors
    .filter((d) => d.active || d.name === value.doctor || d.name === value.listDoctor)
    .map((d) => ({ value: d.name, label: d.name }));
  const splitDoctor = !!value.listDoctor && !!value.doctor && value.listDoctor !== value.doctor;

  function setDoctor(name: string) {
    const follows = !value.listDoctor || value.listDoctor === value.doctor;
    set({ doctor: name || null, listDoctor: follows ? name || null : value.listDoctor });
  }

  function setItem(index: number, patch: Partial<ApptDraftItem>) {
    set({ items: value.items.map((it, i) => (i === index ? { ...it, ...patch } : it)) });
  }

  const sessionNumber = (raw: string) => {
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) && n > 0 ? Math.min(n, 999) : null;
  };

  return (
    <div className="flex flex-col gap-3.5">
      <Field label="Customer name" htmlFor={id("name")}>
        <Input
          id={id("name")}
          value={value.customerName}
          onChange={(e) => set({ customerName: e.target.value })}
          aria-invalid={missing.includes("customer name") || undefined}
          placeholder="As on the booking"
          autoComplete="off"
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Date" htmlFor={id("date")}>
          <Input
            id={id("date")}
            type="date"
            value={value.date ?? ""}
            onChange={(e) => set({ date: e.target.value || null })}
            aria-invalid={missing.includes("date") || undefined}
          />
        </Field>
        <Field label="Time" htmlFor={id("time")}>
          <Input
            id={id("time")}
            type="time"
            step={300}
            value={value.timeStart ?? ""}
            onChange={(e) => {
              const t = e.target.value || null;
              // An end that is no longer after the start is dropped rather than saved wrong.
              const end = t && value.timeEnd && value.timeEnd > t ? value.timeEnd : null;
              set({ timeStart: t, timeEnd: end, timeText: t ? formatTime(t) : "" });
            }}
          />
        </Field>
        <Field label={splitDoctor ? "Attending" : "Doctor"} htmlFor={id("doctor")}>
          <Select
            id={id("doctor")}
            value={value.doctor ?? ""}
            onChange={setDoctor}
            options={doctorOptions}
            placeholder="Choose…"
            invalid={missing.includes("doctor")}
          />
        </Field>
        <Field
          label="Until"
          htmlFor={id("until")}
          hint={
            endsBeforeStart
              ? undefined
              : value.timeEnd
                ? "When the room is free again."
                : `Optional. Empty = ${roomRules.defaultMinutes} min in the room.`
          }
          error={endsBeforeStart ? "Must be after the start time." : undefined}
        >
          <Input
            id={id("until")}
            type="time"
            step={300}
            value={value.timeEnd ?? ""}
            min={value.timeStart ?? undefined}
            disabled={!value.timeStart}
            aria-invalid={endsBeforeStart || undefined}
            onChange={(e) => set({ timeEnd: e.target.value || null })}
          />
        </Field>
        <Field label="Room" htmlFor={id("room")} className="col-span-2">
          <RoomPickerField
            id={id("room")}
            value={value.room}
            date={value.date}
            timeStart={value.timeStart}
            timeEnd={endsBeforeStart ? null : value.timeEnd}
            apptId={value.id}
            groupId={value.groupId ?? null}
            onChange={(room, groupWith) => set({ room, groupWith })}
          />
        </Field>
        {splitDoctor ? (
          <Field
            label="Schedule column"
            htmlFor={id("list")}
            className="col-span-2"
            hint="The doctor list this booking sits under on the board."
          >
            <Select
              id={id("list")}
              value={value.listDoctor ?? ""}
              onChange={(v) => set({ listDoctor: v || null })}
              options={doctorOptions}
            />
          </Field>
        ) : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] font-medium text-ink-2">Treatments</span>
        <div className="flex flex-col gap-1.5">
          {value.items.map((it, i) => (
            <div key={`${it.code ?? "x"}-${i}`} className="flex items-center gap-2">
              <span className="min-w-0 flex-1">
                <TreatmentChip item={it} size="md" />
              </span>
              <label className="flex items-center gap-1 text-[11.5px] text-ink-3">
                Session
                <input
                  inputMode="numeric"
                  value={it.sessionNo ?? ""}
                  onChange={(e) => setItem(i, { sessionNo: sessionNumber(e.target.value) })}
                  aria-label="Session number"
                  className="tnum h-6 w-8 rounded-sm border border-line bg-surface text-center text-[12px] text-ink outline-none focus:border-accent/60"
                />
                /
                <input
                  inputMode="numeric"
                  value={it.sessionTotal ?? ""}
                  onChange={(e) => setItem(i, { sessionTotal: sessionNumber(e.target.value) })}
                  aria-label="Sessions in the package"
                  className="tnum h-6 w-8 rounded-sm border border-line bg-surface text-center text-[12px] text-ink outline-none focus:border-accent/60"
                />
              </label>
              <button
                type="button"
                onClick={() => set({ items: value.items.filter((_, j) => j !== i) })}
                aria-label="Remove treatment"
                className="inline-flex size-6 items-center justify-center rounded-md text-ink-3 hover:bg-muted hover:text-ink"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
          <div>
            <TreatmentPicker
              exclude={value.items.map((i) => i.code)}
              onPick={(item) => set({ items: [...value.items, item] })}
            />
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] font-medium text-ink-2">Tags</span>
        <div className="flex flex-wrap gap-1.5">
          {TAGS.map((tag) => {
            const on = value.tags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={on}
                onClick={() => set({ tags: on ? value.tags.filter((t) => t !== tag) : [...value.tags, tag] })}
                className={cn(
                  "h-6 rounded-full border px-2.5 text-[11.5px] font-semibold tracking-wide transition-colors",
                  on
                    ? "border-ink bg-ink text-white"
                    : "border-line bg-surface text-ink-3 hover:border-line-strong hover:text-ink",
                )}
              >
                {tag}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Agent / referrer" htmlFor={id("agent")}>
          <Input id={id("agent")} value={value.agent} onChange={(e) => set({ agent: e.target.value })} autoComplete="off" />
        </Field>
        <Field label="Member code" htmlFor={id("member")}>
          <Input
            id={id("member")}
            value={value.memberCode}
            onChange={(e) => set({ memberCode: e.target.value })}
            className="font-mono text-[12px]"
            autoComplete="off"
          />
        </Field>
      </div>

      <Field
        label="Other names"
        htmlFor={id("alt")}
        hint="Another name the DO may be under, such as the name on the IC."
      >
        <TagInput
          id={id("alt")}
          value={value.altNames}
          onChange={(altNames) => set({ altNames })}
          placeholder="None"
        />
      </Field>

      <Field
        label="DO / document no."
        htmlFor={id("refs")}
        hint="CS adds the DO number here once the DO is issued. On a new booking, a number typed in Package is picked up too."
      >
        <TagInput
          id={id("refs")}
          value={value.docRefs}
          onChange={(docRefs) => set({ docRefs })}
          transform={(s) => s.toUpperCase()}
          placeholder="HSCMW-KPMG-DO01791"
          mono
        />
      </Field>

      <Field label="Package" htmlFor={id("package")}>
        <Input id={id("package")} value={value.packageText} onChange={(e) => set({ packageText: e.target.value })} autoComplete="off" />
      </Field>

      <Field label="Remarks" htmlFor={id("remarks")}>
        <Textarea
          id={id("remarks")}
          value={value.remarks}
          onChange={(e) => set({ remarks: e.target.value })}
          rows={2}
          className="min-h-14"
        />
      </Field>

      <div className={cn("grid gap-3", showStatus ? "grid-cols-2" : "grid-cols-1")}>
        <Field
          label="NRIC / passport"
          htmlFor={id("nric")}
          hint={
            value.nric === undefined && value.nricMasked
              ? `On file: ${value.nricMasked}. Type to replace it.`
              : "Stored in full, shown masked."
          }
        >
          <Input
            id={id("nric")}
            value={value.nric ?? ""}
            onChange={(e) => {
              const next = { ...value };
              if (e.target.value) next.nric = e.target.value;
              else delete next.nric;
              onChange(finalizeDraft(next));
            }}
            placeholder={value.nricMasked || "000000-00-0000"}
            className="font-mono text-[12px]"
            autoComplete="off"
          />
        </Field>
        {showStatus ? (
          <Field label="Status" htmlFor={id("status")}>
            <Select
              id={id("status")}
              value={value.status}
              onChange={(v) => set({ status: v as ApptStatus })}
              options={APPT_STATUSES.map((s) => ({ value: s, label: STATUS_META[s].label }))}
            />
          </Field>
        ) : null}
      </div>
    </div>
  );
}

"use client";

import {
  ArrowUp,
  CalendarDays,
  ChevronDown,
  Clock,
  DoorOpen,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Keyboard,
  Pencil,
  Stethoscope,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogTitle, SheetContent } from "@/components/ui/dialog";
import { Orb, Skeleton, Spark, Spinner } from "@/components/ui/misc";
import { TagInput } from "@/components/ui/tag-input";
import { describeAudit, VIA_LABEL } from "@/features/activity/describe";
import { can, canSetDocRefs, canSetRemarks } from "@/features/auth/permissions";
import { refineDraftsAction } from "@/features/intake/actions";
import { useApp } from "@/features/reference/context";
import { GroupMembers } from "@/features/rooms/components/group-members";
import { formatSpan, toMinutes } from "@/features/rooms/occupancy";
import { formatDay, formatStamp, formatTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import {
  deleteAppointmentAction,
  loadTimelineAction,
  restoreAppointmentAction,
  revealNricAction,
  setDocRefsAction,
  updateAppointmentAction,
} from "../actions";
import { appointmentToDraft, draftBlockers } from "../draft";
import type { TimelineEntry } from "../queries";
import { STATUS_META } from "../status";
import { APPT_STATUSES, type Appointment, type ApptDraft, type ApptStatus } from "../types";
import { ApptForm } from "./appt-form";
import { RemarksEditor } from "./quick-controls";
import { TagChip, TreatmentChip } from "./treatment-chip";

/**
 * One appointment, in full: status, treatments, DO number, details, history, and the ways to
 * change it (tap a status, tell MJ AI, or edit the form). A drawer on desktop, a sheet on mobile.
 */
export function ApptDrawer({
  appt,
  loading = false,
  onClose,
  onStatus,
  onChanged,
}: {
  appt: Appointment | null;
  /** Opened by number: the appointment is on its way. */
  loading?: boolean;
  onClose: () => void;
  onStatus: (id: number, status: ApptStatus) => void;
  /** Something about the appointment was saved; whoever holds it should read it again. */
  onChanged?: () => void;
}) {
  return (
    <Dialog open={!!appt || loading} onOpenChange={(open) => (open ? null : onClose())}>
      <SheetContent aria-describedby={undefined}>
        {appt ? (
          <DrawerBody key={appt.id} appt={appt} onClose={onClose} onStatus={onStatus} onChanged={onChanged} />
        ) : (
          <div className="flex flex-col gap-4 px-5 pb-8 pt-6 mobile:pt-2" aria-busy="true">
            <DialogTitle className="sr-only">Loading the appointment</DialogTitle>
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-7 w-3/5" />
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="mt-2 h-10 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
          </div>
        )}
      </SheetContent>
    </Dialog>
  );
}

function DrawerBody({
  appt,
  onClose,
  onStatus,
  onChanged,
}: {
  appt: Appointment;
  onClose: () => void;
  onStatus: (id: number, status: ApptStatus) => void;
  onChanged?: () => void;
}) {
  const { user, roomById } = useApp();
  const room = appt.roomId !== null ? (roomById.get(appt.roomId) ?? null) : null;
  const start = toMinutes(appt.timeStart);
  const end = toMinutes(appt.timeEnd);
  const [edit, setEdit] = useState<{ draft: ApptDraft; byAi: boolean } | null>(null);
  const [saving, startSaving] = useTransition();
  const canKey = can(user, "key");
  const canStatus = can(user, "status");
  const canRemark = canSetRemarks(user);

  function save() {
    if (!edit) return;
    startSaving(async () => {
      const res = await updateAppointmentAction(appt.id, edit.draft, edit.byAi ? "ai" : "human");
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Appointment updated");
      setEdit(null);
      onChanged?.();
    });
  }

  function remove() {
    startSaving(async () => {
      const res = await deleteAppointmentAction(appt.id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      onClose();
      toast(`Deleted ${appt.customerName}`, {
        description: "Removed from the schedule and the recon.",
        action: {
          label: "Undo",
          onClick: async () => {
            const undo = await restoreAppointmentAction(appt.id);
            if (undo.ok) toast.success("Appointment restored");
            else toast.error(undo.error);
          },
        },
      });
    });
  }

  const meta = STATUS_META[appt.status];

  return (
    <>
      <header className="border-b border-line px-5 pb-4 pt-5 pr-14 mobile:pt-1">
        <div className="flex items-center gap-2 text-[12px] text-ink-3">
          <span className="tnum font-mono">#{appt.id}</span>
          <Badge tone={meta.tone}>{meta.label}</Badge>
          {appt.createdVia === "ai" ? (
            <Badge tone="accent">
              <Spark className="size-3" />
              Read by MJ AI
            </Badge>
          ) : appt.source === "xlsx" ? (
            <Badge tone="neutral">
              <FileSpreadsheet />
              From the sheet
            </Badge>
          ) : (
            <Badge tone="neutral">
              <Keyboard />
              Keyed in
            </Badge>
          )}
        </div>
        <DialogTitle className="mt-2.5 text-[21px] leading-tight tracking-[-0.025em] [overflow-wrap:anywhere] mobile:text-[23px]">
          {appt.customerName}
        </DialogTitle>
        <DialogDescription className="mt-2 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px] text-ink-2">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="size-3.5 text-ink-3" />
            {formatDay(appt.date)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Clock className="size-3.5 text-ink-3" />
            {start !== null
              ? end !== null && end > start
                ? formatSpan(start, end)
                : formatTime(appt.timeStart)
              : appt.timeText || "No time"}
          </span>
          {appt.doctor ? (
            <span className="inline-flex items-center gap-1.5">
              <Stethoscope className="size-3.5 text-ink-3" />
              {appt.doctor}
            </span>
          ) : null}
          {appt.room ? (
            <span className="inline-flex items-center gap-1.5">
              <DoorOpen className="size-3.5 text-ink-3" />
              {appt.room}
              {room && room.pax !== null ? <span className="text-ink-3">· {room.pax} pax</span> : null}
              {appt.roomStaff ? ` / ${appt.roomStaff}` : ""}
              {appt.roomId === null ? <span className="text-warn-ink">(not in the room list)</span> : null}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-ink-3">
              <DoorOpen className="size-3.5" />
              No room yet
            </span>
          )}
        </DialogDescription>
      </header>

      {edit ? (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {edit.byAi ? (
              <p className="ai-frame mb-4 flex items-start gap-2 rounded-xl bg-accent-soft/60 px-3 py-2.5 text-[13px] leading-snug text-accent-ink">
                <Spark className="mt-0.5 size-3.5" />
                MJ AI applied your change. Check the fields, then save.
              </p>
            ) : null}
            <ApptForm
              value={edit.draft}
              onChange={(draft) => setEdit({ ...edit, draft })}
              showStatus
              missing={draftBlockers(edit.draft)}
            />
          </div>
          <footer className="flex items-center justify-end gap-2 border-t border-line bg-subtle/60 px-5 py-3">
            <Button variant="ghost" onClick={() => setEdit(null)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="primary" onClick={save} disabled={saving || draftBlockers(edit.draft).length > 0}>
              {saving ? <Spinner /> : null}
              Save changes
            </Button>
          </footer>
        </>
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {canStatus ? (
              <Section>
                <div role="radiogroup" aria-label="Status" className="grid grid-cols-5 gap-0.5 rounded-xl bg-ink/[0.055] p-1">
                  {APPT_STATUSES.map((s) => (
                    <button
                      key={s}
                      type="button"
                      role="radio"
                      aria-checked={appt.status === s}
                      onClick={() => (appt.status === s ? null : onStatus(appt.id, s))}
                      className={cn(
                        "h-8.5 rounded-lg text-[12px] font-medium transition-[background-color,color,box-shadow] duration-200 mobile:h-10 mobile:text-[11.5px]",
                        appt.status === s
                          ? "bg-surface text-ink shadow-[0_0_0_1px_oklch(0.25_0.04_280/0.05),var(--shadow-sm)]"
                          : "text-ink-3 hover:text-ink",
                      )}
                    >
                      {STATUS_META[s].label}
                    </button>
                  ))}
                </div>
                {STATUS_META[appt.status].inactive ? (
                  <p className="mt-2 text-[12px] leading-snug text-ink-3">
                    This visit did not happen, so the recon does not expect a DO for it.
                  </p>
                ) : null}
              </Section>
            ) : null}

            {appt.needsReview && appt.reviewNotes.length ? (
              <Section>
                <div className="flex items-start gap-2 rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-[12.5px] leading-snug text-warn-ink">
                  <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
                  <ul className="flex flex-col gap-0.5">
                    {appt.reviewNotes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                </div>
              </Section>
            ) : null}

            <Section title="Treatments">
              {appt.items.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {appt.items.map((it) => (
                    <TreatmentChip key={it.id} item={it} size="md" />
                  ))}
                </div>
              ) : (
                <p className="text-[12.5px] text-ink-3">No treatment recorded.</p>
              )}
            </Section>

            {canRemark || appt.remarks ? (
              <Section title="Remarks">
                {/* Keyed by the saved value, like the DO number below. */}
                <RemarksEditor key={appt.remarks} appt={appt} canRemark={canRemark} onSaved={onChanged} />
              </Section>
            ) : null}

            <Section title="DO number">
              {/* Keyed by the saved value: when it changes (an edit, another person), the editor restarts from it. */}
              <DocRefs key={appt.docRefs.join("|")} appt={appt} editable={canSetDocRefs(user)} onSaved={onChanged} />
            </Section>

            {appt.groupId ? (
              <Section title="Comes with">
                <div className="text-[12.5px]">
                  <GroupMembers appt={appt} canEdit={canKey} onChanged={onChanged} />
                </div>
              </Section>
            ) : null}

            <Section title="Details">
              <dl className="grid grid-cols-[108px_1fr] gap-x-3 gap-y-2 text-[12.5px]">
                {appt.listDoctor && appt.listDoctor !== appt.doctor ? (
                  <Row label="Schedule column">{appt.listDoctor}</Row>
                ) : null}
                {appt.tags.length ? (
                  <Row label="Tags">
                    <span className="flex flex-wrap gap-1">
                      {appt.tags.map((t) => (
                        <TagChip key={t} tag={t} />
                      ))}
                    </span>
                  </Row>
                ) : null}
                {appt.agent ? <Row label="Agent">{appt.agent}</Row> : null}
                {appt.altNames.length ? <Row label="Also known as">{appt.altNames.join(", ")}</Row> : null}
                {appt.memberCode ? (
                  <Row label="Member code">
                    <span className="font-mono text-[12px]">{appt.memberCode}</span>
                  </Row>
                ) : null}
                {appt.nricMasked ? (
                  <Row label="NRIC / passport">
                    <Nric id={appt.id} masked={appt.nricMasked} canReveal={canKey} />
                  </Row>
                ) : null}
                {appt.packageText ? <Row label="Package">{appt.packageText}</Row> : null}
                {!appt.tags.length && !appt.agent && !appt.memberCode && !appt.nricMasked && !appt.packageText ? (
                  <p className="col-span-2 text-ink-3">Nothing else recorded.</p>
                ) : null}
              </dl>
            </Section>

            {appt.rawText ? (
              <Section>
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center gap-1 text-[12px] font-medium text-ink-3 hover:text-ink">
                    <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
                    {appt.source === "xlsx" ? `As written in the sheet${appt.sheetRef ? ` (${appt.sheetRef})` : ""}` : "As typed"}
                  </summary>
                  <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-subtle p-2.5 font-mono text-[11.5px] leading-relaxed text-ink-2">
                    {appt.rawText}
                  </pre>
                </details>
              </Section>
            ) : null}

            <Section title="History">
              <Timeline id={appt.id} stamp={appt.updatedAt} />
            </Section>
          </div>

          {canKey ? (
            <footer className="flex flex-col gap-2.5 border-t border-line bg-subtle/60 px-5 py-3">
              <AiEdit appt={appt} onResult={(draft) => setEdit({ draft, byAi: true })} />
              <div className="flex items-center gap-2">
                <Button variant="danger-ghost" size="sm" onClick={remove} disabled={saving}>
                  <Trash2 />
                  Delete
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="ml-auto"
                  onClick={() => setEdit({ draft: appointmentToDraft(appt), byAi: false })}
                >
                  <Pencil />
                  Edit
                </Button>
              </div>
            </footer>
          ) : null}
        </>
      )}
    </>
  );
}

function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="border-b border-line px-5 py-4 last:border-b-0">
      {title ? <h3 className="mb-2 text-[11px] font-medium uppercase tracking-wider text-ink-3">{title}</h3> : null}
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-ink-3">{label}</dt>
      <dd className="min-w-0 text-ink [overflow-wrap:anywhere]">{children}</dd>
    </>
  );
}

/** DO number(s) on the appointment. CS adds it after issuing the DO; it is what the recon keys on. */
function DocRefs({ appt, editable, onSaved }: { appt: Appointment; editable: boolean; onSaved?: () => void }) {
  const [refs, setRefs] = useState(appt.docRefs);
  const [pending, start] = useTransition();
  const dirty = refs.join("|") !== appt.docRefs.join("|");

  if (!editable) {
    return appt.docRefs.length ? (
      <div className="flex flex-wrap gap-1.5">
        {appt.docRefs.map((r) => (
          <span key={r} className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-[11.5px] text-ink">
            {r}
          </span>
        ))}
      </div>
    ) : (
      <p className="text-[12.5px] text-ink-3">None recorded yet.</p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <TagInput
        value={refs}
        onChange={setRefs}
        transform={(s) => s.toUpperCase()}
        placeholder="Add the DO number once issued"
        mono
      />
      {dirty ? (
        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await setDocRefsAction(appt.id, refs);
                if (res.ok) {
                  toast.success("DO number saved");
                  onSaved?.();
                } else toast.error(res.error);
              })
            }
          >
            {pending ? <Spinner /> : null}
            Save DO number
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setRefs(appt.docRefs)} disabled={pending}>
            Cancel
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Masked by default. Revealing asks the server (role-checked, logged) and hides again after 20 s. */
function Nric({ id, masked, canReveal }: { id: number; masked: string; canReveal: boolean }) {
  const [full, setFull] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  function toggle() {
    if (full) {
      setFull(null);
      return;
    }
    start(async () => {
      const res = await revealNricAction(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setFull(res.data);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setFull(null), 20_000);
    });
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="tnum font-mono text-[12px]">{full ?? masked}</span>
      {canReveal ? (
        <button
          type="button"
          onClick={toggle}
          disabled={pending}
          aria-label={full ? "Hide the NRIC" : "Show the full NRIC (this is logged)"}
          title={full ? "Hide" : "Show in full (logged)"}
          className="inline-flex size-5 items-center justify-center rounded-sm text-ink-3 hover:bg-muted hover:text-ink"
        >
          {pending ? <Spinner className="size-3" /> : full ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
        </button>
      ) : null}
    </span>
  );
}

function Timeline({ id, stamp }: { id: number; stamp: string }) {
  const [entries, setEntries] = useState<TimelineEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Reload whenever the appointment changes (its updatedAt moves on every write).
  useEffect(() => {
    let alive = true;
    loadTimelineAction(id).then((res) => {
      if (!alive) return;
      if (res.ok) setEntries(res.data);
      else setError(res.error);
    });
    return () => {
      alive = false;
    };
  }, [id, stamp]);

  if (error) return <p className="text-[12.5px] text-ink-3">{error}</p>;
  if (!entries) {
    return (
      <div className="flex flex-col gap-2.5">
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-4 w-3/5" />
      </div>
    );
  }
  if (!entries.length) return <p className="text-[12.5px] text-ink-3">No history yet.</p>;
  return (
    <ol className="relative flex flex-col gap-3 before:absolute before:bottom-1 before:left-[5px] before:top-1.5 before:w-px before:bg-line">
      {entries.map((e) => {
        const text = describeAudit(e.action, e.detail);
        return (
          <li key={e.id} className="relative pl-5 text-[12.5px] leading-snug">
            <span
              className={cn(
                "absolute left-0 top-1 size-[11px] rounded-full border-2 border-surface",
                e.via === "ai" ? "bg-ai" : e.via === "import" ? "bg-info" : "bg-ink-4",
              )}
            />
            <p className="text-ink">{text.title}</p>
            {text.detail ? <p className="text-ink-3 [overflow-wrap:anywhere]">{text.detail}</p> : null}
            <p className="mt-0.5 text-[11.5px] text-ink-4">
              {e.actorName}
              {e.via !== "human" ? ` · via ${VIA_LABEL[e.via] ?? e.via}` : ""} · {formatStamp(e.ts)}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

/** "Move to Friday 3pm", "add NAD", "room VIP 2": Claude edits the draft, a person confirms it. */
function AiEdit({ appt, onResult }: { appt: Appointment; onResult: (draft: ApptDraft) => void }) {
  const [text, setText] = useState("");
  const [pending, start] = useTransition();

  function submit() {
    const instruction = text.trim();
    if (!instruction || pending) return;
    start(async () => {
      const res = await refineDraftsAction([appointmentToDraft(appt)], instruction);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const next = res.data[0];
      if (!next) {
        toast.error("MJ AI couldn't apply that change. Try wording it differently.");
        return;
      }
      setText("");
      onResult({ ...next, id: appt.id, key: `a${appt.id}` });
    });
  }

  return (
    <div
      className={cn(
        "ai-frame flex items-center gap-2 rounded-full bg-surface py-1 pl-2.5 pr-1 shadow-sm [--ai-frame-opacity:0.55] focus-within:shadow-glow focus-within:[--ai-frame-opacity:1]",
        pending && "ai-working [--ai-frame-opacity:1]",
      )}
    >
      <Orb size={20} thinking={pending} />
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
        disabled={pending}
        placeholder={pending ? "MJ AI is updating the booking…" : "Tell MJ AI what to change: “move to Friday 3pm”"}
        aria-label="Describe a change for MJ AI to apply"
        className="h-8 min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-ink-3 mobile:h-9.5 mobile:text-[16px]"
      />
      <Button
        variant={text.trim() ? "ai" : "subtle"}
        size="icon-sm"
        className="rounded-full"
        onClick={submit}
        disabled={pending || !text.trim()}
        aria-label="Apply with MJ AI"
      >
        {pending ? <Spinner /> : <ArrowUp />}
      </Button>
    </div>
  );
}

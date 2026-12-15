"use client";

import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CircleAlert,
  FileSpreadsheet,
  RotateCcw,
  TriangleAlert,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd, Spinner } from "@/components/ui/misc";
import { setStatusAction, updateAppointmentAction } from "@/features/appointments/actions";
import { TreatmentChip } from "@/features/appointments/components/treatment-chip";
import { appointmentToDraft, draftBlockers, sessionLabel } from "@/features/appointments/draft";
import { useApptSheet } from "@/features/appointments/sheet-context";
import { STATUS_META } from "@/features/appointments/status";
import type { Appointment, ApptDraft, ApptStatus } from "@/features/appointments/types";
import { refineDraftsAction } from "@/features/intake/actions";
import { DraftCard } from "@/features/intake/components/draft-card";
import type { EditProposal } from "@/features/intake/types";
import { useApp, useTreatmentName } from "@/features/reference/context";
import { sharedInBatch } from "@/features/rooms/occupancy";
import { formatDay, formatDayShort, formatRange, formatTime } from "@/lib/dates";
import { cn, plural } from "@/lib/utils";
import { useAgent } from "../context";
import type { DraftsMessage, EditsMessage, ImportMessage, StatusMessage, TextMessage } from "../types";
import { DataCard } from "./cards";
import { RichText } from "./rich-text";

const lead = "text-[14.5px] leading-relaxed text-ink mobile:text-[15.5px]";
const quiet = "text-[13px] text-ink-3";

/* ------------------------------------------------------------------ drafts */

/** Appointments MJ AI read from a message, shown the way they will be saved. Confirm to save. */
export function DraftsBlock({ message }: { message: DraftsMessage }) {
  const agent = useAgent();
  const sheet = useApptSheet();
  const { roomRules } = useApp();
  const { drafts, state } = message;

  if (state === "replaced") return <p className={quiet}>Earlier version, replaced by the one below.</p>;
  if (state === "discarded") return <p className={quiet}>Discarded. Nothing was saved.</p>;

  if (state === "saved" && message.saved) {
    const { ids, dates } = message.saved;
    const first = [...dates].sort()[0];
    return (
      <div className="overflow-hidden rounded-2xl bg-surface shadow-[0_0_0_1px_var(--color-ok-line),var(--shadow-sm)]">
        <div className="flex items-center gap-3 bg-ok-soft/70 px-3.5 py-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ok text-white shadow-sm">
            <Check className="size-4" strokeWidth={3} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold text-ink">{plural(ids.length, "appointment")} saved</p>
            <p className="text-[12.5px] text-ink-3">
              {dates.length === 1 ? formatDay(first) : `${dates.length} days, from ${formatDayShort(first)}`}
            </p>
          </div>
          <Button asChild variant="secondary" size="sm">
            <Link href={`/schedule?date=${first}&hl=${ids.join(".")}`}>
              Schedule
              <ArrowUpRight />
            </Link>
          </Button>
        </div>
        <ul className="divide-y divide-line/70">
          {drafts.map((d, i) => (
            <li key={d.key}>
              <button
                type="button"
                disabled={!ids[i]}
                onClick={() => (ids[i] ? sheet.open(ids[i]) : null)}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[13px] hover:bg-ink/[0.03]"
              >
                <span className="tnum w-16 shrink-0 text-ink-3">{d.timeStart ? formatTime(d.timeStart) : d.timeText || "No time"}</span>
                <span className="min-w-0 flex-1 truncate font-medium text-ink">{d.customerName}</span>
                <span className="shrink-0 text-ink-3">{d.doctor}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const blocked = drafts.filter((d) => draftBlockers(d).length > 0).length;
  const saving = state === "saving";
  const sharing = sharedInBatch(drafts, roomRules);
  return (
    <div className="flex flex-col gap-2.5">
      <p className={lead}>
        I read <span className="font-semibold">{plural(drafts.length, "appointment")}</span>. Check{" "}
        {drafts.length > 1 ? "them" : "it"}, then save. To fix something, just tell me.
      </p>
      {drafts.map((d, i) => (
        <DraftCard
          key={d.key}
          draft={d}
          index={i}
          total={drafts.length}
          onChange={(next) => agent.changeDrafts(message.id, drafts.map((x) => (x.key === d.key ? next : x)))}
          onRemove={() => agent.changeDrafts(message.id, drafts.filter((x) => x.key !== d.key))}
        />
      ))}
      {sharing.map((s) => (
        <p key={`${s.room}:${s.names[0]}`} className="flex items-start gap-2 rounded-xl bg-ink/[0.04] px-3 py-2 text-[13px] leading-snug text-ink-2">
          <Users className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
          <span>
            {s.names.join(" and ")} are in {s.room} at the same time, so they are saved as one group sharing the room. If
            they are not together, give one of them another room first.
          </span>
        </p>
      ))}
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <Button variant="primary" size="lg" onClick={() => agent.saveBatch(message.id)} disabled={saving || blocked > 0}>
          {saving ? <Spinner /> : <Check strokeWidth={2.6} />}
          Save {drafts.length > 1 ? `${drafts.length} appointments` : "appointment"}
          <Kbd className="ml-1 bg-white/15 text-white/80 mobile:hidden">↵</Kbd>
        </Button>
        <Button variant="ghost" size="lg" onClick={() => agent.discardBatch(message.id)} disabled={saving}>
          Discard
        </Button>
        {blocked ? (
          <span className="flex items-center gap-1.5 text-[12.5px] text-warn-ink">
            <CircleAlert className="size-3.5" />
            {blocked === 1 ? "1 still needs a name, date or doctor" : `${blocked} still need a name, date or doctor`}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ status changes */

function ApptLine({ appt }: { appt: Appointment }) {
  return (
    <div className="min-w-0 flex-1">
      <p className="flex items-center gap-2 text-[14px] font-medium text-ink">
        <span className="truncate">{appt.customerName}</span>
        <span className="tnum font-mono text-[11.5px] font-normal text-ink-4">#{appt.id}</span>
      </p>
      <p className="mt-0.5 text-[12.5px] text-ink-3">
        {formatDay(appt.date)}
        {appt.timeStart ? ` · ${formatTime(appt.timeStart)}` : ""}
        {appt.doctor ? ` · ${appt.doctor}` : ""}
      </p>
      {appt.items.length ? (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {appt.items.map((it) => (
            <TreatmentChip key={it.id} item={it} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

const card = "rounded-2xl bg-surface p-3.5 shadow-[0_0_0_1px_var(--color-line),var(--shadow-sm)]";
const notFound = "rounded-2xl border border-dashed border-line-strong px-3.5 py-3 text-[13px] leading-relaxed text-ink-3";

/** "Alice Tan no show today": the matching appointments, each confirmed with one tap. */
export function StatusBlock({ message }: { message: StatusMessage }) {
  const agent = useAgent();
  const done = message.applied;
  const [pendingId, setPendingId] = useState<number | null>(null);

  async function apply(appt: Appointment, status: ApptStatus) {
    setPendingId(appt.id);
    const res = await setStatusAction(appt.id, status, "ai");
    setPendingId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    agent.updateMessage(message.id, (m) =>
      m.role === "agent" && m.kind === "status" ? { ...m, applied: { ...m.applied, [appt.id]: status } } : m,
    );
  }

  return (
    <div className="flex flex-col gap-3.5">
      {message.proposals.map((p, i) => (
        <div key={`${p.query}-${i}`} className="flex flex-col gap-2">
          <p className={cn(lead, "flex flex-wrap items-center gap-x-2 gap-y-1")}>
            Mark “{p.query}” as <Badge tone={STATUS_META[p.status].tone}>{STATUS_META[p.status].label}</Badge>
            {p.candidates.length > 1 ? <span className={quiet}>Which one?</span> : null}
          </p>
          {p.candidates.length === 0 ? (
            <p className={notFound}>
              I couldn&apos;t find that appointment. Check the name, or add the date: “{p.query} no show 27/10”.
            </p>
          ) : (
            p.candidates.map((a) => {
              const applied = done[a.id];
              return (
                <div key={a.id} className={cn(card, "flex items-center gap-3")}>
                  <ApptLine appt={a} />
                  {applied ? (
                    <Badge tone="ok" className="h-6 px-2">
                      <Check />
                      {STATUS_META[applied].label}
                    </Badge>
                  ) : a.status === p.status ? (
                    <Badge tone="neutral">Already {STATUS_META[p.status].label.toLowerCase()}</Badge>
                  ) : (
                    <Button variant="primary" size="sm" disabled={pendingId !== null} onClick={() => void apply(a, p.status)}>
                      {pendingId === a.id ? <Spinner /> : null}
                      {STATUS_META[p.status].action}
                    </Button>
                  )}
                </div>
              );
            })
          )}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ edits to existing appointments */

type DiffRow = { label: string; from: string; to: string };

function useDiff() {
  const nameOf = useTreatmentName();
  return (before: ApptDraft, after: ApptDraft): DiffRow[] => {
    const rows: DiffRow[] = [];
    const add = (label: string, a: string, b: string) => {
      if (a.trim() !== b.trim()) rows.push({ label, from: a.trim() || "none", to: b.trim() || "none" });
    };
    const time = (d: ApptDraft) => (d.timeStart ? formatTime(d.timeStart) : d.timeText);
    const items = (d: ApptDraft) =>
      d.items.map((i) => [nameOf(i.code, i.raw), sessionLabel(i)].filter(Boolean).join(" ")).join(", ");
    add("Date", before.date ? formatDay(before.date) : "", after.date ? formatDay(after.date) : "");
    add("Time", time(before), time(after));
    add("Doctor", before.doctor ?? "", after.doctor ?? "");
    add("Room", before.room, after.room);
    add("Customer", before.customerName, after.customerName);
    add("Treatments", items(before), items(after));
    add("Status", STATUS_META[before.status].label, STATUS_META[after.status].label);
    add("Tags", before.tags.join(", "), after.tags.join(", "));
    add("Agent", before.agent, after.agent);
    add("DO number", before.docRefs.join(", "), after.docRefs.join(", "));
    add("Package", before.packageText, after.packageText);
    add("Remarks", before.remarks, after.remarks);
    return rows;
  };
}

function EditProposalCard({
  proposal,
  applied,
  onApplied,
}: {
  proposal: EditProposal;
  applied: boolean;
  onApplied: () => void;
}) {
  const sheet = useApptSheet();
  const diff = useDiff();
  const [target, setTarget] = useState<Appointment | null>(proposal.candidates.length === 1 ? proposal.candidates[0] : null);
  const [draft, setDraft] = useState<ApptDraft | null>(proposal.proposed);
  const [busy, setBusy] = useState<"prepare" | "apply" | null>(null);

  async function prepare(appt: Appointment) {
    setTarget(appt);
    setBusy("prepare");
    const res = await refineDraftsAction([appointmentToDraft(appt)], proposal.change);
    setBusy(null);
    if (!res.ok || !res.data[0]) {
      toast.error(res.ok ? "I couldn't apply that change. Open the appointment to edit it." : res.error);
      return;
    }
    setDraft({ ...res.data[0], id: appt.id, key: `a${appt.id}` });
  }

  async function apply() {
    if (!target || !draft) return;
    setBusy("apply");
    const res = await updateAppointmentAction(target.id, draft, "ai");
    setBusy(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    onApplied();
  }

  if (proposal.candidates.length === 0) {
    return (
      <p className={notFound}>
        I couldn&apos;t find an appointment for “{proposal.query}”. Add the date, or use its number, for example “#123{" "}
        {proposal.change}”.
      </p>
    );
  }

  // Several bookings match: the person picks one, then MJ AI prepares the change for it.
  if (!target || (!draft && busy !== "prepare")) {
    return (
      <div className="flex flex-col gap-2">
        {proposal.candidates.map((a) => (
          <div key={a.id} className={cn(card, "flex items-center gap-3")}>
            <ApptLine appt={a} />
            <Button variant="secondary" size="sm" onClick={() => void prepare(a)}>
              This one
            </Button>
          </div>
        ))}
      </div>
    );
  }

  const rows = draft ? diff(appointmentToDraft(target), draft) : [];
  return (
    <div className={cn(card, "flex flex-col gap-3")}>
      <ApptLine appt={target} />
      {busy === "prepare" ? (
        <div className="flex flex-col gap-2">
          <div className="skeleton-ai h-4 w-3/5" />
          <div className="skeleton-ai h-4 w-2/5" />
        </div>
      ) : rows.length === 0 ? (
        <p className="flex items-start gap-2 rounded-xl bg-warn-soft px-3 py-2 text-[12.5px] leading-snug text-warn-ink">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          Nothing would change. Open the appointment to edit it by hand.
        </p>
      ) : (
        <dl className="flex flex-col gap-1.5 rounded-xl bg-subtle px-3 py-2.5">
          {rows.map((r) => (
            <div key={r.label} className="grid grid-cols-[84px_1fr] items-baseline gap-x-2 text-[13px]">
              <dt className="text-ink-3">{r.label}</dt>
              <dd className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                <span className="text-ink-3 line-through decoration-ink-4/70 [overflow-wrap:anywhere]">{r.from}</span>
                <ArrowRight className="size-3 shrink-0 translate-y-px text-ink-4" />
                <span className="font-medium text-ink [overflow-wrap:anywhere]">{r.to}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {applied ? (
          <Badge tone="ok" className="h-6 px-2">
            <Check />
            Updated
          </Badge>
        ) : (
          <Button variant="primary" size="sm" onClick={() => void apply()} disabled={busy !== null || rows.length === 0}>
            {busy === "apply" ? <Spinner /> : <Check strokeWidth={2.6} />}
            Apply change
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={() => sheet.open(target.id)}>
          Open
          <ArrowUpRight />
        </Button>
      </div>
    </div>
  );
}

/** "Move Alice Tan to 3pm tomorrow": what would change, old next to new, applied on confirmation. */
export function EditsBlock({ message }: { message: EditsMessage }) {
  const agent = useAgent();
  return (
    <div className="flex flex-col gap-3.5">
      {message.proposals.map((p, i) => (
        <div key={`${p.query}-${i}`} className="flex flex-col gap-2">
          <p className={lead}>
            {p.candidates.length > 1 && !p.proposed ? "Which appointment should I change? " : "Here is the change. "}
            <span className="text-ink-3">“{p.change}”</span>
          </p>
          <EditProposalCard
            proposal={p}
            applied={message.applied.includes(i)}
            onApplied={() =>
              agent.updateMessage(message.id, (m) =>
                m.role === "agent" && m.kind === "edits" ? { ...m, applied: [...m.applied, i] } : m,
              )
            }
          />
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ a file dropped into the chat */

export function ImportBlock({ message }: { message: ImportMessage }) {
  const r = message.result;
  const stats: [string, number][] =
    r.kind === "do"
      ? [["New lines", r.inserted], ["Changed", r.updated], ["Removed", r.removed]]
      : r.kind === "appointments"
        ? [["New", r.inserted], ["Updated", r.updated], ["Unchanged", r.unchanged], ["Removed", r.removed]]
        : [["Added", r.added], ["Updated", r.updated], ["Ways to write", r.aliases]];
  const title = r.kind === "do" ? "DO listing imported" : r.kind === "appointments" ? "Appointment sheet imported" : "Treatment list updated";
  const detail =
    r.kind === "do"
      ? `${r.lines} lines in ${r.docs} documents, ${formatRange(r.dateMin, r.dateMax)}`
      : r.kind === "appointments"
        ? `${plural(r.total, "appointment")} over ${plural(r.days, "day")}, ${formatRange(r.dateMin, r.dateMax)}`
        : r.filename;
  const next =
    r.kind === "do"
      ? { href: `/recon?from=${r.dateMin}&to=${r.dateMax}`, label: "Open the reconciliation" }
      : r.kind === "appointments"
        ? { href: `/schedule?date=${r.dateMin}`, label: "Open the schedule" }
        : { href: "/catalog", label: "Open the catalog" };
  const warnings = r.kind === "catalog" ? [] : r.warnings;

  return (
    <div className="overflow-hidden rounded-2xl bg-surface shadow-[0_0_0_1px_var(--color-line),var(--shadow-sm)]">
      <div className="flex items-start gap-3 px-3.5 pt-3.5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-ok-soft text-ok-ink">
          <FileSpreadsheet className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-ink">{title}</p>
          <p className="mt-0.5 text-[12.5px] leading-snug text-ink-3">{detail}</p>
        </div>
      </div>
      <dl className="grid grid-cols-3 gap-2 px-3.5 py-3 sm:grid-cols-4">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-xl bg-subtle px-2.5 py-2">
            <dd className="text-[17px] font-semibold leading-none tracking-[-0.02em] text-ink">{value}</dd>
            <dt className="mt-1 text-[11.5px] text-ink-3">{label}</dt>
          </div>
        ))}
      </dl>
      {r.kind === "appointments" && r.review > 0 ? (
        <p className="mx-3.5 mb-3 flex items-start gap-2 rounded-xl bg-warn-soft px-3 py-2 text-[12.5px] leading-snug text-warn-ink">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          {r.review === 1 ? "1 entry needs a look" : `${r.review} entries need a look`} (no name, no treatment, or a treatment not in
          the catalog).
        </p>
      ) : null}
      {warnings.length ? (
        <ul className="mx-3.5 mb-3 flex flex-col gap-1 text-[12px] leading-snug text-ink-3">
          {warnings.slice(0, 3).map((w) => (
            <li key={w}>{w}</li>
          ))}
          {warnings.length > 3 ? <li>and {warnings.length - 3} more notes</li> : null}
        </ul>
      ) : null}
      <Link
        href={next.href}
        className="flex items-center justify-between gap-2 border-t border-line/70 bg-subtle/60 px-3.5 py-2.5 text-[12.5px] font-medium text-ink-2 hover:text-ink"
      >
        {next.label}
        <ArrowUpRight className="size-3.5" />
      </Link>
    </div>
  );
}

/* ------------------------------------------------------------------ words */

/** A reply or an answer. Answers stream in, name what MJ AI is doing, and carry the data it used. */
export function TextBlock({ message }: { message: TextMessage }) {
  const agent = useAgent();
  return (
    <div className="flex flex-col gap-2.5">
      {message.note ? <p className="shimmer-text text-[14px] font-medium mobile:text-[15px]">{message.note}</p> : null}
      {message.text ? (
        message.error ? (
          <p className="flex items-start gap-2 text-[14.5px] leading-relaxed text-ink mobile:text-[15.5px]">
            <CircleAlert className="mt-1 size-4 shrink-0 text-danger" />
            {message.text}
          </p>
        ) : (
          <RichText text={message.text} streaming={!message.done} />
        )
      ) : null}
      {message.cards.map((c, i) => (
        <DataCard key={i} card={c} />
      ))}
      {message.error && message.retry ? (
        <div>
          <Button variant="secondary" size="sm" onClick={() => agent.send(message.retry ?? "")} disabled={agent.busy}>
            <RotateCcw />
            Try again
          </Button>
        </div>
      ) : null}
      {message.answered && message.done && !message.error ? (
        <p className="text-[11.5px] leading-snug text-ink-4">
          From your appointments and the DO listing. Check important numbers on the Reconciliation page.
        </p>
      ) : null}
    </div>
  );
}

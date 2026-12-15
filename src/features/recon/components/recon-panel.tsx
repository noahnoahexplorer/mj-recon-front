"use client";

import { ArrowUpRight, Check, RotateCcw } from "lucide-react";
import { useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogTitle, SheetContent } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Spark, Spinner } from "@/components/ui/misc";
import { useApptSheet } from "@/features/appointments/sheet-context";
import { formatDay, formatStamp, formatTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { acknowledgeLineAction, decideItemAction, undoDecisionAction } from "../actions";
import { decisionsFor, type Decision } from "../decisions";
import type { MatchSuggestion, ReconLineSide, ReconRow } from "../types";
import { ResultBadge } from "./recon-table";

export function ReconPanel({
  row,
  suggestion,
  canResolve,
  onClose,
  onDecided,
}: {
  row: ReconRow | null;
  suggestion: MatchSuggestion | null;
  canResolve: boolean;
  onClose: () => void;
  onDecided: (key: string) => void;
}) {
  return (
    <Dialog open={!!row} onOpenChange={(open) => (open ? null : onClose())}>
      <SheetContent aria-describedby={undefined}>
        {row ? (
          <PanelBody key={row.key} row={row} suggestion={suggestion} canResolve={canResolve} onDecided={onDecided} />
        ) : null}
      </SheetContent>
    </Dialog>
  );
}

function PanelBody({
  row,
  suggestion,
  canResolve,
  onDecided,
}: {
  row: ReconRow;
  suggestion: MatchSuggestion | null;
  canResolve: boolean;
  onDecided: (key: string) => void;
}) {
  const sheet = useApptSheet();
  const [note, setNote] = useState("");
  const [docRef, setDocRef] = useState("");
  const [pending, start] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const appt = row.appt;
  const decisions = appt && !row.resolution ? decisionsFor(row.status, !!row.line) : [];
  const offersDoNumber = decisions.some((d) => d.id === "do_issued");

  function decide(decision: Decision["id"], opts: { lineKey?: string; fromAi?: boolean } = {}) {
    if (!appt) return;
    setBusyId(decision + (opts.fromAi ? ":ai" : ""));
    start(async () => {
      const res = await decideItemAction({
        appointmentId: appt.id,
        treatmentCode: appt.code,
        decision,
        note,
        lineKey: opts.lineKey ?? row.line?.lineKey ?? null,
        docRef: decision === "do_issued" ? docRef : undefined,
        fromAi: opts.fromAi,
      });
      setBusyId(null);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Decision recorded", { description: "It applies to every later recon run." });
      onDecided(row.key);
    });
  }

  function acknowledge() {
    if (!row.line) return;
    const lineKey = row.line.lineKey;
    setBusyId("ack");
    start(async () => {
      const res = await acknowledgeLineAction(lineKey, note);
      setBusyId(null);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      onDecided(row.key);
      toast("DO line acknowledged", {
        description: "It no longer shows under To check.",
        action: {
          label: "Undo",
          onClick: async () => {
            const undo = await undoDecisionAction({ lineKey });
            if (!undo.ok) toast.error(undo.error);
          },
        },
      });
    });
  }

  function undo() {
    if (!appt) return;
    setBusyId("undo");
    start(async () => {
      const res = await undoDecisionAction({ appointmentId: appt.id, treatmentCode: appt.code });
      setBusyId(null);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Decision undone");
      onDecided(row.key);
    });
  }

  return (
    <>
      <header className="border-b border-line px-5 pb-4 pt-5 pr-12">
        <div className="flex flex-wrap items-center gap-2">
          <ResultBadge result={row.result} />
          <span className="text-[12px] text-ink-3">{row.statusLabel}</span>
        </div>
        <DialogTitle className="mt-2 text-[18px] leading-snug [overflow-wrap:anywhere]">
          {appt ? appt.customer : (row.line?.name ?? "DO line")}
        </DialogTitle>
        <DialogDescription className="mt-1 text-[12.5px] leading-relaxed text-ink-2">
          {row.remark || (appt ? "Appointment and DO listing agree." : "A delivered treatment with no appointment.")}
        </DialogDescription>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <Block title="Appointment">
          {appt ? (
            <>
              <dl className="grid grid-cols-[112px_1fr] gap-x-3 gap-y-1.5 text-[12.5px]">
                <Row label="Date">
                  {formatDay(appt.date)}
                  {appt.time ? ` · ${formatTime(appt.time)}` : ""}
                </Row>
                <Row label="Doctor">{appt.doctor || "Not set"}</Row>
                <Row label="Treatment">{appt.treatment}</Row>
                <Row label="DO no. on appt">
                  {appt.docRefs.length ? (
                    <span className="font-mono text-[11.5px]">{appt.docRefs.join(", ")}</span>
                  ) : (
                    <span className="text-ink-3">None recorded</span>
                  )}
                </Row>
                {appt.tags.length ? <Row label="Tags">{appt.tags.join(", ")}</Row> : null}
              </dl>
              {/* Opens over this panel, so the recon stays where it was. */}
              <Button variant="ghost" size="sm" className="-ml-2 mt-2" onClick={() => sheet.open(appt.id)}>
                Open appointment #{appt.id}
                <ArrowUpRight />
              </Button>
            </>
          ) : (
            <p className="text-[12.5px] text-ink-3">
              No appointment was found for this DO line. Often a walk-in (for example a Vit D3 injection) or a booking that
              was never keyed in.
            </p>
          )}
        </Block>

        <Block title={row.candidate ? "DO listing line (candidate)" : "DO listing line"}>
          {row.line ? (
            <LineCard line={row.line} />
          ) : (
            <p className="text-[12.5px] text-ink-3">Nothing in the DO listing matches this customer and treatment.</p>
          )}
        </Block>

        {suggestion && appt ? (
          <Block>
            <div className="ai-frame rounded-xl bg-accent-soft/50 p-3.5">
              <p className="flex items-center gap-2 text-[12.5px] font-semibold text-accent-ink">
                <Spark className="size-3.5" />
                MJ AI suggests this DO line
                <Badge tone="accent">{suggestion.confidence} confidence</Badge>
              </p>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-2">{suggestion.reason}</p>
              <div className="mt-2.5 rounded-lg bg-surface p-3 ring-1 ring-line">
                <LineCard line={suggestion.line} />
              </div>
              {canResolve ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={pending}
                    onClick={() => decide("manual_match", { lineKey: suggestion.line.lineKey, fromAi: true })}
                  >
                    {busyId === "manual_match:ai" ? <Spinner /> : <Check />}
                    Same customer: correct
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={pending}
                    onClick={() => decide("reject_match", { lineKey: suggestion.line.lineKey, fromAi: true })}
                  >
                    {busyId === "reject_match:ai" ? <Spinner /> : null}
                    Not a match
                  </Button>
                </div>
              ) : null}
            </div>
          </Block>
        ) : null}

        {row.hints.length ? (
          <Block title="Other DO lines for this customer">
            <ul className="flex flex-col gap-1 text-[12px] leading-snug text-ink-2">
              {row.hints.map((h) => (
                <li key={h} className="rounded-md bg-subtle px-2.5 py-1.5 [overflow-wrap:anywhere]">
                  {h}
                </li>
              ))}
            </ul>
          </Block>
        ) : null}

        {row.resolution ? (
          <Block title="Decision">
            <div className="flex items-start gap-2.5 rounded-lg border border-ok-line bg-ok-soft px-3 py-2.5">
              <Check className="mt-0.5 size-4 shrink-0 text-ok-ink" />
              <div className="min-w-0 flex-1 text-[12.5px] leading-snug">
                <p className="font-medium text-ok-ink">{row.resolution.label}</p>
                {row.resolution.note ? <p className="mt-0.5 text-ink-2">{row.resolution.note}</p> : null}
                <p className="mt-0.5 text-[11.5px] text-ink-3">
                  {row.resolution.by || "Unknown"}
                  {row.resolution.at ? ` · ${formatStamp(row.resolution.at)}` : ""}
                </p>
              </div>
              {canResolve ? (
                <Button variant="secondary" size="sm" onClick={undo} disabled={pending}>
                  {busyId === "undo" ? <Spinner /> : <RotateCcw />}
                  Undo
                </Button>
              ) : null}
            </div>
          </Block>
        ) : null}
      </div>

      {canResolve && !row.resolution && (decisions.length > 0 || (!appt && row.line)) ? (
        <footer className="flex flex-col gap-3 border-t border-line bg-subtle/60 px-5 py-4">
          <h3 className="text-[11px] font-medium uppercase tracking-wider text-ink-3">What happened?</h3>
          {appt ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                {decisions.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    title={d.hint}
                    disabled={pending}
                    onClick={() => decide(d.id)}
                    className={cn(
                      "flex h-9 items-center justify-center gap-1.5 rounded-md border px-2 text-[12.5px] font-medium transition-colors disabled:opacity-50",
                      d.primary
                        ? "border-ink bg-ink text-white hover:bg-ink/88"
                        : "border-line bg-surface text-ink shadow-xs hover:border-line-strong hover:bg-subtle",
                    )}
                  >
                    {busyId === d.id ? <Spinner /> : null}
                    {d.label}
                  </button>
                ))}
              </div>
              {offersDoNumber ? (
                <Input
                  value={docRef}
                  onChange={(e) => setDocRef(e.target.value)}
                  placeholder="DO number for “DO issued now” (optional)"
                  aria-label="DO number to write onto the appointment"
                  className="font-mono text-[12px]"
                  autoComplete="off"
                />
              ) : null}
            </>
          ) : (
            <Button variant="primary" onClick={acknowledge} disabled={pending}>
              {busyId === "ack" ? <Spinner /> : <Check />}
              Acknowledge: no appointment needed
            </Button>
          )}
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note for the record (optional)"
            aria-label="Note"
            rows={1}
            className="min-h-8.5"
          />
          <p className="text-[11.5px] leading-snug text-ink-3">
            Decisions are saved with your name and apply to every later run, so a settled row does not come back.
          </p>
        </footer>
      ) : null}
    </>
  );
}

function Block({ title, children }: { title?: string; children: ReactNode }) {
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

function LineCard({ line }: { line: ReconLineSide }) {
  return (
    <dl className="grid grid-cols-[112px_1fr] gap-x-3 gap-y-1.5 text-[12.5px]">
      {line.doNo ? (
        <Row label="DO No.">
          <span className="font-mono text-[11.5px]">{line.doNo}</span>
        </Row>
      ) : null}
      <Row label="Document No.">
        <span className="font-mono text-[11.5px]">{line.docNo}</span>
      </Row>
      <Row label="Name">{line.name}</Row>
      {line.memberCode ? (
        <Row label="Member Code">
          <span className="font-mono text-[11.5px]">{line.memberCode}</span>
        </Row>
      ) : null}
      <Row label="Trxn Date">{formatDay(line.trxnDate)}</Row>
      <Row label="Product">
        <span className="font-mono text-[11.5px] text-ink-2">{line.productCode}</span> {line.productName}
      </Row>
      <Row label="Qty">
        {line.delivered} delivered{line.pending ? ` · ${line.pending} left` : ""}
      </Row>
      {line.deliveryStatus ? <Row label="Delivery Status">{line.deliveryStatus}</Row> : null}
    </dl>
  );
}

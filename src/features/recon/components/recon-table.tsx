"use client";

import { Check } from "lucide-react";

import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Spark } from "@/components/ui/misc";
import { formatDayShort, formatTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { RESULT, type MatchSuggestion, type ReconResultKind, type ReconRow } from "../types";

const RESULT_TONE: Record<ReconResultKind, BadgeTone> = {
  [RESULT.NO_DO]: "danger",
  [RESULT.NOT_TALLY]: "warn",
  [RESULT.DO_ONLY]: "info",
  [RESULT.TALLY]: "ok",
  [RESULT.NOT_CHECKED]: "neutral",
};

export function ResultBadge({ result, count }: { result: ReconResultKind; count?: number }) {
  return (
    <Badge tone={RESULT_TONE[result]} className="h-5.5 px-2 font-semibold tracking-wide">
      {result}
      {typeof count === "number" ? <span className="tnum font-medium opacity-70">{count}</span> : null}
    </Badge>
  );
}

// Same columns, in the same order, as the Excel report: appointment on the left, DO listing on the right.
const COLS = [
  { key: "result", label: "Result", width: 150 },
  { key: "date", label: "Appt date", width: 96 },
  { key: "customer", label: "Customer", width: 190 },
  { key: "doctor", label: "Doctor", width: 84 },
  { key: "treatment", label: "Treatment", width: 180 },
  { key: "doref", label: "DO no. on appointment", width: 172 },
  { key: "apptno", label: "Appt #", width: 62 },
  { key: "dono", label: "DO No.", width: 176 },
  { key: "docno", label: "Document No.", width: 176 },
  { key: "member", label: "Member Code", width: 112 },
  { key: "name", label: "Name", width: 190 },
  { key: "trxn", label: "Trxn Date", width: 86 },
  { key: "pcode", label: "Product Code", width: 92 },
  { key: "pname", label: "Product Name", width: 180 },
  { key: "qty", label: "QTY Delivered", width: 74 },
  { key: "dstatus", label: "Delivery Status", width: 104 },
  { key: "remark", label: "Remark", width: 340 },
] as const;

const APPT_SPAN = 6;
const DO_SPAN = 9;
const TABLE_WIDTH = COLS.reduce((sum, c) => sum + c.width, 0);

const th = "border-b border-line px-2.5 py-1.5 text-left text-[11px] font-medium text-ink-3 whitespace-nowrap";
const td = "border-b border-line/70 px-2.5 py-2 align-top";

/**
 * The recon, row by row, the way the business asked for it: one line per appointment treatment
 * or DO listing line, the appointment on the left and the DO listing on the right, a Result and a
 * Remark. The side that is missing is shown as missing, so a mismatch is visible at a glance.
 */
export function ReconTable({
  rows,
  selectedKey,
  onSelect,
  suggestions,
  pending,
}: {
  rows: ReconRow[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  suggestions: Record<string, MatchSuggestion>;
  pending: boolean;
}) {
  return (
    <div className={cn("min-h-0 flex-1 overflow-auto border-t border-line transition-opacity", pending && "opacity-55")}>
      <table className="border-separate border-spacing-0 text-[12.5px]" style={{ width: TABLE_WIDTH, tableLayout: "fixed" }}>
        <colgroup>
          {COLS.map((c) => (
            <col key={c.key} style={{ width: c.width }} />
          ))}
        </colgroup>
        <thead className="sticky top-0 z-20">
          <tr>
            <th className="sticky left-0 z-10 border-b border-line bg-subtle" />
            <th
              colSpan={APPT_SPAN}
              className="border-b border-l border-line bg-subtle px-2.5 py-1 text-left text-[10.5px] font-semibold uppercase tracking-wider text-ink-2"
            >
              Appointment
            </th>
            <th
              colSpan={DO_SPAN}
              className="border-b border-l border-line bg-info-soft px-2.5 py-1 text-left text-[10.5px] font-semibold uppercase tracking-wider text-info-ink"
            >
              DO listing
            </th>
            <th className="border-b border-l border-line bg-subtle" />
          </tr>
          <tr>
            {COLS.map((c, i) => (
              <th
                key={c.key}
                scope="col"
                className={cn(
                  th,
                  "bg-surface",
                  i === 0 && "sticky left-0 z-10",
                  (i === 1 || i === 1 + APPT_SPAN || i === COLS.length - 1) && "border-l",
                  c.key === "qty" && "text-right",
                )}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const selected = r.key === selectedKey;
            const suggestion = suggestions[r.key];
            const cell = cn(td, selected ? "bg-accent-soft/70" : "bg-surface group-hover:bg-subtle");
            return (
              <tr
                key={r.key}
                onClick={() => onSelect(r.key)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelect(r.key);
                  }
                }}
                tabIndex={0}
                aria-selected={selected}
                className="group cursor-pointer outline-none focus-visible:[&>td]:bg-accent-soft/70"
              >
                <td className={cn(cell, "sticky left-0 z-[5]")}>
                  <ResultBadge result={r.result} />
                </td>

                {r.appt ? (
                  <>
                    <td className={cn(cell, "tnum border-l")}>
                      <span className="block text-ink">{formatDayShort(r.appt.date)}</span>
                      {r.appt.time ? <span className="block text-[11.5px] text-ink-3">{formatTime(r.appt.time)}</span> : null}
                    </td>
                    <td className={cn(cell, "font-medium text-ink [overflow-wrap:anywhere]")}>{r.appt.customer}</td>
                    <td className={cn(cell, "text-ink-2")}>{r.appt.doctor}</td>
                    <td className={cn(cell, "text-ink [overflow-wrap:anywhere]")}>{r.appt.treatment}</td>
                    <td className={cn(cell, "font-mono text-[11.5px] text-ink-2 [overflow-wrap:anywhere]")}>
                      {r.appt.docRefs.join(", ")}
                    </td>
                    <td className={cn(cell, "tnum font-mono text-[11.5px] text-ink-3")}>#{r.appt.id}</td>
                  </>
                ) : (
                  <td colSpan={APPT_SPAN} className={cn(cell, "border-l")}>
                    <Missing>No appointment for this DO line</Missing>
                  </td>
                )}

                {r.line ? (
                  <>
                    <td className={cn(cell, "border-l font-mono text-[11.5px] text-ink [overflow-wrap:anywhere]")}>{r.line.doNo}</td>
                    <td className={cn(cell, "font-mono text-[11.5px] text-ink-2 [overflow-wrap:anywhere]")}>{r.line.docNo}</td>
                    <td className={cn(cell, "font-mono text-[11.5px] text-ink-3 [overflow-wrap:anywhere]")}>{r.line.memberCode}</td>
                    <td className={cn(cell, "font-medium text-ink [overflow-wrap:anywhere]")}>{r.line.name}</td>
                    <td className={cn(cell, "tnum text-ink-2")}>{formatDayShort(r.line.trxnDate)}</td>
                    <td className={cn(cell, "font-mono text-[11.5px] text-ink-2")}>{r.line.productCode}</td>
                    <td className={cn(cell, "text-ink [overflow-wrap:anywhere]")}>{r.line.productName}</td>
                    <td className={cn(cell, "tnum text-right text-ink")}>{r.line.delivered}</td>
                    <td className={cn(cell, "text-ink-2")}>{r.line.deliveryStatus}</td>
                  </>
                ) : (
                  <td colSpan={DO_SPAN} className={cn(cell, "border-l")}>
                    <Missing>{suggestion ? null : "Nothing in the DO listing"}</Missing>
                    {suggestion ? (
                      <span className="inline-flex items-center gap-1.5 text-[12px] text-accent-ink">
                        <Spark className="size-3.5" />
                        MJ AI suggests <span className="font-medium">{suggestion.line.name}</span> ·{" "}
                        <span className="font-mono text-[11.5px]">{suggestion.line.doNo || suggestion.line.docNo}</span> · {suggestion.confidence} confidence
                      </span>
                    ) : null}
                  </td>
                )}

                <td className={cn(cell, "border-l text-ink-2 [overflow-wrap:anywhere]")}>
                  {r.resolution ? (
                    <span className="mb-0.5 flex items-center gap-1 text-[11.5px] font-medium text-ok-ink">
                      <Check className="size-3" />
                      {r.resolution.label}
                      {r.resolution.by ? <span className="font-normal text-ink-3">· {r.resolution.by}</span> : null}
                    </span>
                  ) : null}
                  {r.remark}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Missing({ children }: { children: React.ReactNode }) {
  if (!children) return null;
  return (
    <span className="flex items-center gap-2 text-[12px] italic text-ink-4">
      <span className="h-px w-6 bg-line-strong" />
      {children}
    </span>
  );
}

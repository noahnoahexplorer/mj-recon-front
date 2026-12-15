"use client";

import { Check, Download, FileUp, Scale, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useDeferredValue, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Orb, Spark, Spinner } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { can } from "@/features/auth/permissions";
import { useImport } from "@/features/imports/import-context";
import { useApp } from "@/features/reference/context";
import { formatDayShort, type IsoDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { suggestMatchesAction } from "../actions";
import { PROBLEM_RESULTS, RESULT, type MatchSuggestion, type ReconData, type ReconResultKind, type ReconRow } from "../types";
import { ReconPanel } from "./recon-panel";
import { ResultBadge } from "./recon-table";
import { PeriodPicker } from "./recon-view";

type Tab = "check" | "ok" | "skipped";
const PAGE = 40;

function RowCard({ row, suggestion, onOpen }: { row: ReconRow; suggestion?: MatchSuggestion; onOpen: () => void }) {
  const who = row.appt?.customer ?? row.line?.name ?? "DO line";
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full flex-col gap-1.5 rounded-[18px] bg-surface p-3.5 text-left shadow-[0_0_0_1px_var(--color-line),var(--shadow-xs)] transition-transform duration-200 active:scale-[0.985]"
    >
      <span className="flex items-center gap-2">
        <ResultBadge result={row.result} />
        {row.resolution ? (
          <span className="inline-flex items-center gap-1 text-[12px] font-medium text-ok-ink">
            <Check className="size-3.5" />
            {row.resolution.label}
          </span>
        ) : null}
        <span className="tnum ml-auto text-[12.5px] text-ink-3">{formatDayShort(row.day)}</span>
      </span>
      <span className="text-[15.5px] font-semibold leading-snug tracking-[-0.015em] text-ink [overflow-wrap:anywhere]">{who}</span>
      <span className="text-[13px] leading-snug text-ink-2 [overflow-wrap:anywhere]">
        {row.appt
          ? [row.appt.treatment, row.appt.doctor].filter(Boolean).join(" · ")
          : row.line
            ? `${row.line.productName} · ${row.line.doNo || row.line.docNo}`
            : ""}
      </span>
      {suggestion ? (
        <span className="mt-0.5 inline-flex items-start gap-1.5 text-[12.5px] leading-snug text-accent-ink">
          <Spark className="mt-0.5 size-3.5" />
          <span>
            MJ AI suggests <span className="font-medium">{suggestion.line.name}</span> ({suggestion.confidence} confidence)
          </span>
        </span>
      ) : row.remark ? (
        <span className="line-clamp-2 text-[12.5px] leading-snug text-ink-3">{row.remark}</span>
      ) : null}
    </button>
  );
}

/**
 * The reconciliation on a phone: the same rows and words as the desktop table, one card each.
 * Tap a card to see both sides and record what happened.
 */
export function ReconMobile({ data }: { data: ReconData }) {
  const { user, today } = useApp();
  const router = useRouter();
  const importer = useImport();
  const [tab, setTab] = useState<Tab>(data.counts.toCheck > 0 || data.counts.tally === 0 ? "check" : "ok");
  const [filter, setFilter] = useState<ReconResultKind | null>(null);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [shown, setShown] = useState(PAGE);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Record<string, MatchSuggestion>>({});
  const [suggesting, startSuggest] = useTransition();
  const [navigating, startNav] = useTransition();

  const canResolve = can(user, "resolve");
  const canUpload = can(user, "upload_do");

  const rows = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return data.rows.filter((r) => {
      if (tab === "check" && !PROBLEM_RESULTS.includes(r.result)) return false;
      if (tab === "ok" && r.result !== RESULT.TALLY) return false;
      if (tab === "skipped" && r.result !== RESULT.NOT_CHECKED) return false;
      if (tab === "check" && filter && r.result !== filter) return false;
      if (!q) return true;
      return [r.appt?.customer, r.appt?.treatment, r.appt?.doctor, r.line?.name, r.line?.doNo, r.line?.docNo, r.line?.productName, r.remark]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [data.rows, tab, filter, deferredQuery]);

  const selected = selectedKey ? (data.rows.find((r) => r.key === selectedKey) ?? null) : null;

  function suggest() {
    startSuggest(async () => {
      const res = await suggestMatchesAction(data.from, data.to);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const map: Record<string, MatchSuggestion> = {};
      for (const s of res.data) map[s.rowKey] = s;
      setSuggestions(map);
      if (res.data.length) {
        toast.success(`MJ AI found ${res.data.length} likely ${res.data.length === 1 ? "match" : "matches"}`);
        setTab("check");
        setFilter(RESULT.NO_DO);
      } else {
        toast("No confident matches", { description: "Nothing MJ AI would bet on for this period." });
      }
    });
  }

  const chips: [ReconResultKind, number][] = [
    [RESULT.NO_DO, data.counts.noDo],
    [RESULT.NOT_TALLY, data.counts.notTally],
    [RESULT.DO_ONLY, data.counts.doOnly],
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-col gap-3 px-4 pt-2">
        <div className="flex items-center gap-2">
          <h1 className="title min-w-0 flex-1 truncate text-[32px] text-ink">Reconciliation</h1>
          <a
            href={`/api/export/recon?from=${data.from}&to=${data.to}`}
            download
            aria-label="Download as Excel"
            className="glass inline-flex size-9 items-center justify-center rounded-full text-ink-2 active:scale-95"
          >
            <Download className="size-4" />
          </a>
          {canUpload ? (
            <button
              type="button"
              onClick={() => importer.open()}
              aria-label="Upload the DO listing"
              className="inline-flex size-9 items-center justify-center rounded-full bg-ink text-white shadow-md active:scale-95"
            >
              <FileUp className="size-4" />
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <PeriodPicker
            from={data.from}
            to={data.to}
            today={today}
            uploads={data.uploads}
            pending={navigating}
            align="start"
            onPick={(from: IsoDate, to: IsoDate) => startNav(() => router.push(`/recon?from=${from}&to=${to}`))}
          />
          {canResolve && data.counts.noDo > 0 && data.counts.doOnly > 0 ? (
            <Button variant="secondary" onClick={suggest} disabled={suggesting} className="ai-frame min-w-0 flex-1 shadow-sm">
              {suggesting ? <Spinner /> : <Spark className="size-3.5" />}
              <span className="truncate">{suggesting ? "Comparing names…" : "Suggest matches"}</span>
            </Button>
          ) : null}
        </div>

        <Segmented
          label="Result group"
          stretch
          value={tab}
          onChange={(v) => {
            setTab(v);
            setFilter(null);
            setShown(PAGE);
          }}
          options={[
            { value: "check", label: "To check", count: data.counts.toCheck },
            { value: "ok", label: "Tally OK", count: data.counts.tally },
            { value: "skipped", label: "Skipped", count: data.counts.notChecked },
          ]}
        />

        {tab === "check" ? (
          <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4" role="group" aria-label="Filter by result">
            {chips.map(([kind, count]) => (
              <button
                key={kind}
                type="button"
                aria-pressed={filter === kind}
                onClick={() => {
                  setFilter(filter === kind ? null : kind);
                  setShown(PAGE);
                }}
                className={cn(
                  "shrink-0 rounded-full transition-[box-shadow,opacity] duration-200",
                  filter === kind ? "ring-2 ring-ink/70 ring-offset-2 ring-offset-canvas" : filter ? "opacity-45" : "",
                )}
              >
                <ResultBadge result={kind} count={count} />
              </button>
            ))}
          </div>
        ) : null}

        <label className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setShown(PAGE);
            }}
            placeholder="Search name, document, treatment"
            aria-label="Search the rows"
            className="glass h-11 w-full rounded-full pl-10 pr-10 text-[16px] text-ink outline-none placeholder:text-ink-3"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear the search"
              className="absolute right-2 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 active:bg-ink/[0.06]"
            >
              <X className="size-4" />
            </button>
          ) : null}
        </label>
      </header>

      <div className={cn("min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-3 transition-opacity duration-200", navigating && "opacity-50")}>
        {!data.hasListing && data.rows.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 pb-10 text-center">
            <Orb size={40} />
            <p className="mt-3 text-[16px] font-semibold tracking-[-0.015em] text-ink">Nothing to reconcile yet</p>
            <p className="max-w-[270px] text-[13.5px] leading-relaxed text-ink-3">
              Upload CS&apos;s Issue DO Listing, or send the file to MJ AI in the chat.
            </p>
            {canUpload ? (
              <Button variant="primary" className="mt-3" onClick={() => importer.open()}>
                <FileUp />
                Upload the DO listing
              </Button>
            ) : null}
          </div>
        ) : rows.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 pb-10 text-center">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-ink/[0.045] text-ink-3">
              <Scale className="size-[22px]" />
            </span>
            <p className="mt-2 text-[16px] font-semibold tracking-[-0.015em] text-ink">
              {query ? "No rows match your search" : tab === "check" && !filter ? "Everything tallies" : "No rows here"}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {rows.slice(0, shown).map((r) => (
              <RowCard key={r.key} row={r} suggestion={suggestions[r.key]} onOpen={() => setSelectedKey(r.key)} />
            ))}
            {rows.length > shown ? (
              <Button variant="secondary" className="mt-1" onClick={() => setShown((n) => n + PAGE)}>
                Show {Math.min(PAGE, rows.length - shown)} more of {rows.length}
              </Button>
            ) : null}
          </div>
        )}
      </div>

      <ReconPanel
        row={selected}
        suggestion={selected ? (suggestions[selected.key] ?? null) : null}
        canResolve={canResolve}
        onClose={() => setSelectedKey(null)}
        onDecided={(key) => {
          setSuggestions((s) => {
            const { [key]: _gone, ...rest } = s;
            void _gone;
            return rest;
          });
          setSelectedKey(null);
        }}
      />
    </div>
  );
}

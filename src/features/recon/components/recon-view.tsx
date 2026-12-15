"use client";

import { CalendarRange, Download, FileSpreadsheet, FileUp, Info, Scale, Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeferredValue, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/menu";
import { EmptyState, Spark, Spinner } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { useAgent } from "@/features/agent/context";
import { can } from "@/features/auth/permissions";
import { useImport } from "@/features/imports/import-context";
import { useApp } from "@/features/reference/context";
import { TimeAgo } from "@/components/ui/time-ago";
import { addMonths, endOfMonth, formatRange, isIsoDate, startOfMonth, type IsoDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { suggestMatchesAction } from "../actions";
import { PROBLEM_RESULTS, RESULT, type MatchSuggestion, type ReconData, type ReconResultKind } from "../types";
import { ReconPanel } from "./recon-panel";
import { ReconTable, ResultBadge } from "./recon-table";

type Tab = "check" | "ok" | "skipped";

export function ReconView({ data }: { data: ReconData }) {
  const { user, today } = useApp();
  const router = useRouter();
  const importer = useImport();
  const agent = useAgent();
  const [tab, setTab] = useState<Tab>(data.counts.toCheck > 0 || data.counts.tally === 0 ? "check" : "ok");
  const [filter, setFilter] = useState<ReconResultKind | null>(null);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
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
      const hay = [
        r.appt?.customer, r.appt?.treatment, r.appt?.doctor, r.appt?.docRefs.join(" "), r.appt ? `#${r.appt.id}` : "",
        r.line?.name, r.line?.doNo, r.line?.docNo, r.line?.productName, r.line?.productCode, r.line?.memberCode, r.remark,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [data.rows, tab, filter, deferredQuery]);

  const selected = selectedKey ? (data.rows.find((r) => r.key === selectedKey) ?? null) : null;

  function go(from: IsoDate, to: IsoDate) {
    startNav(() => router.push(`/recon?from=${from}&to=${to}`));
  }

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
        toast.success(`MJ AI found ${res.data.length} likely ${res.data.length === 1 ? "match" : "matches"}`, {
          description: "Open the marked rows to confirm or reject each one.",
        });
        setTab("check");
        setFilter(RESULT.NO_DO);
      } else {
        toast("No confident matches", { description: "MJ AI found nothing it would bet on for this period." });
      }
    });
  }

  const noDoRows = data.counts.noDo;
  const lastUpload = data.uploads[0];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-3.5 px-6 pb-4 pt-5">
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
          <div className="min-w-0">
            <h1 className="title text-[30px] text-ink">Reconciliation</h1>
            <p className="mt-1.5 text-[13.5px] text-ink-3">Every treatment done, checked against CS&apos;s DO listing.</p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {/* One click to a plain-language read of this period, with the numbers it used. */}
            <Button
              variant="secondary"
              className="ai-frame shadow-sm"
              onClick={() =>
                agent.summon({
                  text: `What does the reconciliation for ${formatRange(data.from, data.to)} show, and what should we look at first?`,
                  submit: true,
                })
              }
            >
              <Spark className="size-3.5" />
              Ask MJ AI
            </Button>
            <PeriodPicker from={data.from} to={data.to} today={today} uploads={data.uploads} onPick={go} pending={navigating} />
            <Button asChild variant="secondary">
              <a href={`/api/export/recon?from=${data.from}&to=${data.to}`} download>
                <Download />
                Excel
              </a>
            </Button>
            {canUpload ? (
              <Button variant="primary" onClick={() => importer.open()}>
                <FileUp />
                <span className="hidden sm:inline">Upload DO listing</span>
                <span className="sm:hidden">Upload</span>
              </Button>
            ) : null}
          </div>
        </div>

        {/* What the recon is based on: stated plainly, including what it cannot see. */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl bg-ink/[0.03] px-3.5 py-2.5 text-[13px] text-ink-2">
          <span className="inline-flex items-center gap-1.5">
            <FileSpreadsheet className="size-3.5 text-ink-3" />
            {data.hasListing ? (
              <>
                DO listing on file: <span className="font-medium text-ink">{data.coverage}</span>
              </>
            ) : (
              <span className="font-medium text-warn-ink">No DO listing uploaded yet</span>
            )}
          </span>
          {lastUpload ? (
            <span className="text-ink-3">
              Last upload: {lastUpload.filename} · {lastUpload.lineCount} lines · <TimeAgo ts={lastUpload.uploadedAt} />
              {lastUpload.by ? ` by ${lastUpload.by}` : ""}
            </span>
          ) : null}
          {data.partlyUncovered ? (
            <span className="inline-flex items-center gap-1.5 text-warn-ink">
              <Info className="size-3.5" />
              Part of this period is outside the uploaded listing, so those rows are not checked.
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Result group"
            value={tab}
            onChange={(v) => {
              setTab(v);
              setFilter(null);
            }}
            options={[
              { value: "check", label: "To check", count: data.counts.toCheck },
              { value: "ok", label: "Tally OK", count: data.counts.tally },
              { value: "skipped", label: "Not checked", count: data.counts.notChecked },
            ]}
          />
          {tab === "check" ? (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by result">
              {(
                [
                  [RESULT.NO_DO, data.counts.noDo],
                  [RESULT.NOT_TALLY, data.counts.notTally],
                  [RESULT.DO_ONLY, data.counts.doOnly],
                ] as const
              ).map(([kind, count]) => (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={filter === kind}
                  onClick={() => setFilter(filter === kind ? null : kind)}
                  className={cn(
                    "rounded-full transition-[box-shadow,opacity] duration-150",
                    filter === kind ? "ring-2 ring-ink/70 ring-offset-1" : filter ? "opacity-50 hover:opacity-100" : "hover:opacity-80",
                  )}
                >
                  <ResultBadge result={kind} count={count} />
                </button>
              ))}
            </div>
          ) : null}

          <div className="ml-auto flex items-center gap-2">
            {canResolve && noDoRows > 0 && data.counts.doOnly > 0 ? (
              <Button variant="secondary" onClick={suggest} disabled={suggesting} className="ai-frame border-transparent">
                {suggesting ? <Spinner /> : <Spark className="size-3.5" />}
                {suggesting ? "MJ AI is comparing names…" : "Suggest matches"}
              </Button>
            ) : null}
            <label className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search name, document, treatment…"
                aria-label="Search the rows"
                className="w-[240px] pl-8 pr-7"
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
          </div>
        </div>

        {tab === "skipped" && data.notCheckedBreakdown.length ? (
          <p className="text-[12.5px] leading-relaxed text-ink-3">
            Why: {data.notCheckedBreakdown.map((b) => `${b.label} ${b.count}`).join(" · ")}.
            {data.outOfScopeTags.length ? (
              <>
                {" "}
                Appointments tagged {data.outOfScopeTags.join(" / ")} are skipped on the assumption they are billed in another
                system; this is not confirmed yet.
                {can(user, "admin") ? (
                  <>
                    {" "}
                    <Link href="/settings" className="font-medium text-ink-2 underline underline-offset-2 hover:text-ink">
                      Change the rule
                    </Link>
                    .
                  </>
                ) : null}
              </>
            ) : null}
          </p>
        ) : null}
      </header>

      {!data.hasListing && data.rows.length === 0 ? (
        <div className="flex flex-1 items-center justify-center">
          <EmptyState
            icon={<Scale />}
            title="Nothing to reconcile yet"
            action={
              canUpload ? (
                <Button variant="primary" onClick={() => importer.open()}>
                  <FileUp />
                  Upload the DO listing
                </Button>
              ) : undefined
            }
          >
            Upload the Issue DO Listing export from CS, or drop the file anywhere on this page. The recon then runs for the
            dates in that listing.
          </EmptyState>
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-1 items-center justify-center">
          <EmptyState
            icon={<Scale />}
            title={
              query
                ? "No rows match your search"
                : tab === "check"
                  ? filter
                    ? `No ${filter} rows`
                    : "Everything tallies"
                  : "No rows here"
            }
          >
            {query
              ? "Try a shorter name or a document number."
              : tab === "check" && !filter
                ? "No treatment is missing a DO, nothing differs, and no DO is without an appointment for this period."
                : undefined}
          </EmptyState>
        </div>
      ) : (
        <ReconTable
          rows={rows}
          selectedKey={selectedKey}
          onSelect={setSelectedKey}
          suggestions={suggestions}
          pending={navigating}
        />
      )}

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

export function PeriodPicker({
  from,
  to,
  today,
  uploads,
  onPick,
  pending,
  align = "end",
}: {
  from: IsoDate;
  to: IsoDate;
  today: IsoDate;
  uploads: ReconData["uploads"];
  onPick: (from: IsoDate, to: IsoDate) => void;
  pending: boolean;
  /** Which edge of the button the panel lines up with: "start" when the button sits on the left. */
  align?: "start" | "end";
}) {
  const [open, setOpen] = useState(false);
  const [a, setA] = useState(from);
  const [b, setB] = useState(to);
  const last = uploads.find((u) => u.dateMin && u.dateMax);
  const lastMonth = addMonths(today, -1);
  const presets: { label: string; from: IsoDate; to: IsoDate }[] = [
    ...(last ? [{ label: "Latest DO listing", from: last.dateMin as IsoDate, to: last.dateMax as IsoDate }] : []),
    { label: "This month", from: startOfMonth(today), to: endOfMonth(today) },
    { label: "Last month", from: startOfMonth(lastMonth), to: endOfMonth(lastMonth) },
  ];
  const valid = isIsoDate(a) && isIsoDate(b) && a <= b;

  function pick(f: IsoDate, t: IsoDate) {
    setOpen(false);
    onPick(f, t);
  }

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
      <PopoverContent align={align} className="w-[292px] mobile:w-[min(342px,calc(100vw-32px))]">
        <div className="flex flex-col gap-1">
          {presets.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => pick(p.from, p.to)}
              className={cn(
                "flex items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-muted mobile:py-2.5 mobile:text-[14.5px]",
                p.from === from && p.to === to && "bg-muted font-medium",
              )}
            >
              <span>{p.label}</span>
              <span className="tnum text-[12px] text-ink-3 mobile:text-[13px]">{formatRange(p.from, p.to)}</span>
            </button>
          ))}
        </div>
        <div className="my-2.5 h-px bg-line" />
        <div className="grid grid-cols-2 gap-2">
          <Field label="From" htmlFor="recon-from">
            <Input id="recon-from" type="date" value={a} max={b} onChange={(e) => setA(e.target.value)} className="mobile:px-2.5" />
          </Field>
          <Field label="To" htmlFor="recon-to">
            <Input id="recon-to" type="date" value={b} min={a} onChange={(e) => setB(e.target.value)} className="mobile:px-2.5" />
          </Field>
        </div>
        <Button variant="primary" className="mt-2.5 w-full" disabled={!valid} onClick={() => pick(a, b)}>
          Run for these dates
        </Button>
      </PopoverContent>
    </Popover>
  );
}

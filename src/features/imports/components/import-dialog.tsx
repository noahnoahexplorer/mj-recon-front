"use client";

import { ArrowRight, BookOpenText, CalendarDays, CircleAlert, CircleCheck, FileSpreadsheet, FileUp, Scale, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/misc";
import { can } from "@/features/auth/permissions";
import { useApp } from "@/features/reference/context";
import { formatRange } from "@/lib/dates";
import { cn, plural } from "@/lib/utils";
import { importFileAction } from "../actions";
import { useImport } from "../import-context";
import type { ImportResult } from "../types";

type State =
  | { kind: "idle" }
  | { kind: "working"; filename: string }
  | { kind: "done"; result: ImportResult }
  | { kind: "error"; filename: string; message: string };

export function ImportDialog() {
  const importer = useImport();
  return (
    <>
      <GlobalFileDrop />
      <Dialog open={importer.isOpen} onOpenChange={(open) => (open ? null : importer.close())}>
        <DialogContent className="max-w-[520px]">
          {importer.isOpen ? <ImportBody /> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ImportBody() {
  const { user } = useApp();
  const importer = useImport();
  // A file dropped elsewhere in the app arrives through the context: start in the working state.
  const [state, setState] = useState<State>(() =>
    importer.pendingFile ? { kind: "working", filename: importer.pendingFile.name } : { kind: "idle" },
  );
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const started = useRef(false);

  /** Send the file and describe the outcome. Sets no state itself; callers apply the result. */
  const upload = useCallback(async (file: File): Promise<State> => {
    const body = new FormData();
    body.set("file", file);
    const res = await importFileAction(body);
    return res.ok ? { kind: "done", result: res.data } : { kind: "error", filename: file.name, message: res.error };
  }, []);

  function run(file: File) {
    setState({ kind: "working", filename: file.name });
    void upload(file).then(setState);
  }

  const { takeFile } = importer;
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const file = takeFile();
    if (file) void upload(file).then(setState);
  }, [takeFile, upload]);

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) run(file);
  }

  const accepts: { icon: ReactNode; title: string; who: string; allowed: boolean }[] = [
    {
      icon: <Scale />,
      title: "DO listing",
      who: "CS exports it from the system. The recon runs for its dates.",
      allowed: can(user, "upload_do"),
    },
    {
      icon: <CalendarDays />,
      title: "Appointment sheet",
      who: "The Google Sheet as .xlsx, one tab per day. Re-sending updates, never duplicates.",
      allowed: can(user, "import_appt"),
    },
    {
      icon: <BookOpenText />,
      title: "Treatment master",
      who: "The catalog export, edited and sent back.",
      allowed: can(user, "admin"),
    },
  ];

  return (
    <>
      <DialogHeader>
        <DialogTitle>Import a file</DialogTitle>
        <DialogDescription>Drop it in. The file is recognised by its content, so there is nothing to choose.</DialogDescription>
      </DialogHeader>
      <DialogBody className="flex flex-col gap-4">
        {state.kind === "idle" || state.kind === "error" ? (
          <>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={onDrop}
              className={cn(
                "flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-9 text-center transition-colors",
                over ? "border-accent bg-accent-soft" : "border-line-strong bg-subtle/60 hover:border-ink-3 hover:bg-subtle",
              )}
            >
              <span className="flex size-10 items-center justify-center rounded-xl border border-line bg-surface text-ink-2 shadow-xs">
                <FileUp className="size-5" />
              </span>
              <span className="text-[13.5px] font-medium text-ink">Drop an Excel file here, or click to choose</span>
              <span className="text-[12px] text-ink-3">.xlsx, up to 15 MB. The file itself is not stored, only its rows.</span>
            </button>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.xlsm,.csv"
              className="sr-only"
              aria-label="Choose a file to import"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) run(file);
              }}
            />
            {state.kind === "error" ? (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger-line bg-danger-soft px-3 py-2.5 text-[12.5px] leading-snug text-danger-ink">
                <CircleAlert className="mt-px size-4 shrink-0" />
                <span>
                  <span className="font-medium">{state.filename}</span>: {state.message}
                </span>
              </div>
            ) : null}
            <ul className="flex flex-col gap-2.5">
              {accepts.map((a) => (
                <li key={a.title} className={cn("flex items-start gap-3", !a.allowed && "opacity-45")}>
                  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted text-ink-2 [&_svg]:size-3.5">
                    {a.icon}
                  </span>
                  <span className="text-[12.5px] leading-snug">
                    <span className="font-medium text-ink">{a.title}</span>
                    {a.allowed ? null : <span className="text-ink-3"> · not for your role</span>}
                    <span className="block text-ink-3">{a.who}</span>
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : null}

        {state.kind === "working" ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <Spinner className="size-6 text-ink-3" />
            <p className="text-[13.5px] font-medium text-ink">Reading {state.filename}…</p>
            <p className="text-[12px] text-ink-3">Recognising the file and checking every row.</p>
          </div>
        ) : null}

        {state.kind === "done" ? (
          <Result result={state.result} onClose={importer.close} onAgain={() => setState({ kind: "idle" })} />
        ) : null}
      </DialogBody>
    </>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "warn" }) {
  return (
    <div className="flex flex-col rounded-lg bg-subtle px-3 py-2">
      <span className={cn("tnum text-[17px] font-semibold leading-tight", tone === "warn" && value > 0 ? "text-warn-ink" : "text-ink")}>
        {value}
      </span>
      <span className="text-[11.5px] text-ink-3">{label}</span>
    </div>
  );
}

function Result({ result, onClose, onAgain }: { result: ImportResult; onClose: () => void; onAgain: () => void }) {
  const title =
    result.kind === "do" ? "DO listing imported" : result.kind === "appointments" ? "Appointment sheet imported" : "Catalog updated";
  const warnings = result.kind === "catalog" ? [] : result.warnings;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <CircleCheck className="mt-0.5 size-5 shrink-0 text-ok" />
        <div className="min-w-0">
          <p className="text-[14px] font-semibold text-ink">{title}</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-ink-3">
            <FileSpreadsheet className="size-3.5 shrink-0" />
            <span className="truncate">{result.filename}</span>
          </p>
        </div>
      </div>

      {result.kind === "do" ? (
        <>
          <p className="text-[13px] text-ink-2">
            {plural(result.lines, "line")} in {plural(result.docs, "document")}, dated {formatRange(result.dateMin, result.dateMax)}.
          </p>
          <div className="grid grid-cols-3 gap-2">
            <Stat label="New lines" value={result.inserted} />
            <Stat label="Changed" value={result.updated} />
            <Stat label="Removed" value={result.removed} />
          </div>
          <p className="text-[12px] text-ink-3">
            {Object.entries(result.statuses)
              .map(([k, v]) => `${k} ${v}`)
              .join(" · ")}
          </p>
        </>
      ) : null}

      {result.kind === "appointments" ? (
        <>
          <p className="text-[13px] text-ink-2">
            {plural(result.total, "appointment")} over {plural(result.days, "day")}, {formatRange(result.dateMin, result.dateMax)}.
          </p>
          <div className="grid grid-cols-4 gap-2">
            <Stat label="New" value={result.inserted} />
            <Stat label="Updated" value={result.updated} />
            <Stat label="Unchanged" value={result.unchanged} />
            <Stat label="Removed" value={result.removed} />
          </div>
          {result.review ? (
            <p className="flex items-start gap-2 rounded-lg bg-warn-soft px-3 py-2 text-[12.5px] leading-snug text-warn-ink">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              {result.review} need a look (no name, no treatment or an unrecognised treatment). They show as NOT CHECKED in the recon until fixed.
            </p>
          ) : null}
        </>
      ) : null}

      {result.kind === "catalog" ? (
        <div className="grid grid-cols-3 gap-2">
          <Stat label="Added" value={result.added} />
          <Stat label="Updated" value={result.updated} />
          <Stat label="Aliases" value={result.aliases} />
        </div>
      ) : null}

      {warnings.length ? (
        <ul className="flex flex-col gap-1 text-[12px] leading-snug text-warn-ink">
          {warnings.map((w) => (
            <li key={w} className="flex items-start gap-1.5">
              <TriangleAlert className="mt-0.5 size-3 shrink-0" />
              {w}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <Button variant="ghost" onClick={onAgain}>
          Import another
        </Button>
        {result.kind === "appointments" ? (
          <Button asChild variant="secondary" onClick={onClose}>
            <Link href={`/schedule?date=${result.dateMin}`}>View the schedule</Link>
          </Button>
        ) : null}
        {result.kind === "catalog" ? (
          <Button asChild variant="primary" onClick={onClose}>
            <Link href="/catalog">
              Open the catalog
              <ArrowRight />
            </Link>
          </Button>
        ) : (
          <Button asChild variant="primary" onClick={onClose}>
            <Link href={`/recon?from=${result.dateMin}&to=${result.dateMax}`}>
              Run the recon for these dates
              <ArrowRight />
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}

/** Dropping a file anywhere in the app starts an import: no need to find the dialog first. */
function GlobalFileDrop() {
  const importer = useImport();
  const [active, setActive] = useState(false);
  const depth = useRef(0);

  useEffect(() => {
    const hasFiles = (e: globalThis.DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    function enter(e: globalThis.DragEvent) {
      if (!hasFiles(e) || importer.isOpen) return;
      depth.current += 1;
      setActive(true);
    }
    function leave(e: globalThis.DragEvent) {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setActive(false);
    }
    function over(e: globalThis.DragEvent) {
      if (hasFiles(e) && !importer.isOpen) e.preventDefault();
    }
    function drop(e: globalThis.DragEvent) {
      if (!hasFiles(e) || importer.isOpen) return;
      e.preventDefault();
      depth.current = 0;
      setActive(false);
      const file = e.dataTransfer?.files?.[0];
      if (file) importer.open(file);
    }
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [importer]);

  if (!active) return null;
  return (
    <div className="animate-fade-in pointer-events-none fixed inset-0 z-[70] flex items-center justify-center bg-ink/20 p-6 backdrop-blur-[2px]">
      <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-accent bg-surface px-12 py-10 shadow-xl">
        <FileUp className="size-7 text-accent" />
        <p className="text-[15px] font-semibold text-ink">Drop to import</p>
        <p className="text-[12.5px] text-ink-3">DO listing, appointment sheet or treatment master</p>
      </div>
    </div>
  );
}

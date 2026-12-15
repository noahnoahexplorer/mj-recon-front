"use client";

import { BookOpenText, CircleHelp, Download, Plus, Search, ShieldCheck, ShieldOff, X } from "lucide-react";
import { useDeferredValue, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Tooltip } from "@/components/ui/menu";
import { EmptyState, Spinner } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { TagInput } from "@/components/ui/tag-input";
import { can } from "@/features/auth/permissions";
import { useImport } from "@/features/imports/import-context";
import { useApp } from "@/features/reference/context";
import { categoryHue, type Treatment } from "@/features/reference/types";
import { friendlyName } from "@/lib/format";
import { cn, plural } from "@/lib/utils";
import { saveTreatmentAction, type TreatmentInput } from "../actions";

const BLANK: TreatmentInput = {
  code: "",
  name: "",
  category: "",
  requiresDo: true,
  productCodes: [],
  relatedProductCodes: [],
  aliases: [],
  notes: "",
  active: true,
};

/** How the recon can treat a treatment, which is what this page is really about. */
function doState(t: Pick<Treatment, "requiresDo" | "productCodes">): "none" | "ok" | "unverifiable" {
  if (!t.requiresDo) return "none";
  return t.productCodes.length ? "ok" : "unverifiable";
}

export function CatalogView({ treatments }: { treatments: Treatment[] }) {
  const { user } = useApp();
  const importer = useImport();
  const isAdmin = can(user, "admin");
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const [category, setCategory] = useState<string | null>(null);
  const [onlyUnverifiable, setOnlyUnverifiable] = useState(false);
  const [editing, setEditing] = useState<{ input: TreatmentInput; isNew: boolean } | null>(null);

  const categories = useMemo(() => [...new Set(treatments.map((t) => t.category).filter(Boolean))].sort(), [treatments]);
  const unverifiable = treatments.filter((t) => t.active && doState(t) === "unverifiable").length;

  const rows = useMemo(() => {
    const q = deferred.trim().toLowerCase();
    return treatments.filter((t) => {
      if (category && t.category !== category) return false;
      if (onlyUnverifiable && !(t.active && doState(t) === "unverifiable")) return false;
      if (!q) return true;
      return [t.name, t.code, t.category, t.productCodes.join(" "), t.aliases.join(" "), t.notes].join(" ").toLowerCase().includes(q);
    });
  }, [treatments, deferred, category, onlyUnverifiable]);

  function open(t: Treatment) {
    if (!isAdmin) return;
    setEditing({
      isNew: false,
      input: {
        code: t.code,
        name: t.name,
        category: t.category,
        requiresDo: t.requiresDo,
        productCodes: t.productCodes,
        relatedProductCodes: t.relatedProductCodes,
        aliases: t.aliases,
        notes: t.notes,
        active: t.active,
      },
    });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-col gap-3 px-4 pb-3 pt-4 sm:px-6 sm:pt-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="min-w-0">
            <h1 className="title text-[30px] text-ink">Catalog</h1>
            <p className="mt-1.5 text-[13.5px] text-ink-3">
              Standard treatment names, the DO product codes that prove them, and the ways staff write them.
            </p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Button asChild variant="secondary">
              <a href="/api/export/catalog" download>
                <Download />
                Treatment master
              </a>
            </Button>
            {isAdmin ? (
              <>
                <Button variant="secondary" onClick={() => importer.open()}>
                  Import
                </Button>
                <Button variant="primary" onClick={() => setEditing({ input: BLANK, isNew: true })}>
                  <Plus />
                  Add treatment
                </Button>
              </>
            ) : null}
          </div>
        </div>

        {unverifiable ? (
          <button
            type="button"
            onClick={() => setOnlyUnverifiable((v) => !v)}
            aria-pressed={onlyUnverifiable}
            className={cn(
              "flex items-start gap-2.5 rounded-lg border px-3 py-2 text-left text-[12.5px] leading-snug transition-colors",
              onlyUnverifiable ? "border-warn bg-warn-soft" : "border-warn-line bg-warn-soft/60 hover:bg-warn-soft",
            )}
          >
            <CircleHelp className="mt-0.5 size-4 shrink-0 text-warn-ink" />
            <span className="text-warn-ink">
              <span className="font-semibold">{plural(unverifiable, "treatment")} cannot be checked yet.</span> They need a DO
              but have no product code, so the recon reports them as “not checked”. Add the code once CS confirms it.{" "}
              <span className="underline underline-offset-2">{onlyUnverifiable ? "Show all" : "Show them"}</span>
            </span>
          </button>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-[220px] flex-1 sm:max-w-[320px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, code, alias or product code…"
              aria-label="Search the catalog"
              className="pl-8 pr-7"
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
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter by category">
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={category === c}
                data-hue={categoryHue(c)}
                onClick={() => setCategory(category === c ? null : c)}
                className={cn(
                  "inline-flex h-6 items-center gap-1.5 rounded-full border px-2 text-[11.5px] font-medium transition-colors",
                  category === c
                    ? "border-(--hue-line) bg-(--hue-soft) text-(--hue-ink)"
                    : "border-line bg-surface text-ink-3 hover:border-line-strong hover:text-ink",
                )}
              >
                <span className="size-1.5 rounded-full bg-(--hue)" />
                {c}
              </button>
            ))}
          </div>
          <span className="tnum ml-auto text-[12px] text-ink-3">
            {rows.length} of {treatments.length}
          </span>
        </div>
      </header>

      {rows.length === 0 ? (
        <div className="flex flex-1 items-center justify-center">
          <EmptyState icon={<BookOpenText />} title="No treatments match">
            Clear the search or filters.
          </EmptyState>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto border-t border-line">
          <table className="w-full min-w-[980px] border-separate border-spacing-0 text-[12.5px]">
            <thead className="sticky top-0 z-10 bg-surface">
              <tr className="text-left text-[11px] text-ink-3">
                {["Treatment", "Category", "DO check", "Product codes", "Staff also write", "Notes"].map((h) => (
                  <th key={h} scope="col" className="border-b border-line px-3 py-1.5 font-medium first:pl-4 sm:first:pl-6">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const state = doState(t);
                return (
                  <tr
                    key={t.code}
                    onClick={() => open(t)}
                    onKeyDown={(e) => {
                      if (isAdmin && (e.key === "Enter" || e.key === " ")) {
                        e.preventDefault();
                        open(t);
                      }
                    }}
                    tabIndex={isAdmin ? 0 : undefined}
                    className={cn(
                      "outline-none [&>td]:border-b [&>td]:border-line/70 [&>td]:px-3 [&>td]:py-2.5 [&>td]:align-top",
                      isAdmin && "cursor-pointer hover:[&>td]:bg-subtle focus-visible:[&>td]:bg-accent-soft/60",
                      !t.active && "opacity-50",
                    )}
                  >
                    <td className="min-w-[220px] first:pl-4 sm:first:pl-6">
                      <span className="block font-medium text-ink">{friendlyName(t.name)}</span>
                      <span className="font-mono text-[11px] text-ink-3">{t.code}</span>
                      {!t.active ? <Badge className="ml-2">Off</Badge> : null}
                    </td>
                    <td className="whitespace-nowrap">
                      {t.category ? (
                        <span data-hue={categoryHue(t.category)} className="inline-flex items-center gap-1.5 text-ink-2">
                          <span className="size-1.5 rounded-full bg-(--hue)" />
                          {t.category}
                        </span>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap">
                      {state === "ok" ? (
                        <Badge tone="ok">
                          <ShieldCheck />
                          Checked
                        </Badge>
                      ) : state === "none" ? (
                        <Tooltip label="No DO is expected for this (for example a consultation).">
                          <Badge tone="neutral">
                            <ShieldOff />
                            No DO needed
                          </Badge>
                        </Tooltip>
                      ) : (
                        <Tooltip label="Needs a DO, but no product code is mapped yet, so the recon cannot verify it.">
                          <Badge tone="warn">
                            <CircleHelp />
                            Cannot verify
                          </Badge>
                        </Tooltip>
                      )}
                    </td>
                    <td className="min-w-[130px]">
                      <span className="flex flex-wrap gap-1">
                        {t.productCodes.map((c) => (
                          <span key={c} className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-[11px] text-ink">
                            {c}
                          </span>
                        ))}
                        {t.relatedProductCodes.map((c) => (
                          <Tooltip key={c} label="Accepted as “different product keyed” (shown as NOT TALLY).">
                            <span className="rounded-sm border border-dashed border-line-strong px-1.5 py-0.5 font-mono text-[11px] text-ink-3">
                              {c}
                            </span>
                          </Tooltip>
                        ))}
                      </span>
                    </td>
                    <td className="max-w-[340px]">
                      <span className="flex flex-wrap gap-1">
                        {t.aliases.slice(0, 7).map((a) => (
                          <span key={a} className="rounded-full bg-subtle px-2 py-0.5 text-[11.5px] text-ink-2 ring-1 ring-inset ring-line">
                            {a}
                          </span>
                        ))}
                        {t.aliases.length > 7 ? <span className="py-0.5 text-[11.5px] text-ink-3">+{t.aliases.length - 7}</span> : null}
                      </span>
                    </td>
                    <td className="max-w-[260px] text-ink-3">{t.notes}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <TreatmentDialog editing={editing} categories={categories} onClose={() => setEditing(null)} />
    </div>
  );
}

function TreatmentDialog({
  editing,
  categories,
  onClose,
}: {
  editing: { input: TreatmentInput; isNew: boolean } | null;
  categories: string[];
  onClose: () => void;
}) {
  return (
    <Dialog open={!!editing} onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="max-w-[560px]">
        {editing ? <TreatmentForm key={editing.input.code || "new"} {...editing} categories={categories} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function TreatmentForm({
  input,
  isNew,
  categories,
  onClose,
}: {
  input: TreatmentInput;
  isNew: boolean;
  categories: string[];
  onClose: () => void;
}) {
  const [form, setForm] = useState<TreatmentInput>(input);
  const [pending, start] = useTransition();
  const set = (patch: Partial<TreatmentInput>) => setForm((f) => ({ ...f, ...patch }));
  const upper = (s: string) => s.toUpperCase();

  function save() {
    start(async () => {
      const res = await saveTreatmentAction(form);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(isNew ? "Treatment added" : "Treatment saved");
      onClose();
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{isNew ? "Add a treatment" : friendlyName(form.name)}</DialogTitle>
        <DialogDescription>
          Changes apply to new bookings, to MJ AI&apos;s reading and to the next recon run.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="flex max-h-[62vh] flex-col gap-3.5 overflow-y-auto">
        <div className="grid grid-cols-[1fr_150px] gap-3">
          <Field label="Standard name" htmlFor="t-name">
            <Input id="t-name" value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="ANTIOXIDANT IV" autoFocus={isNew} />
          </Field>
          <Field label="Code" htmlFor="t-code" hint={isNew ? "Short, no spaces" : undefined}>
            <Input
              id="t-code"
              value={form.code}
              onChange={(e) => set({ code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "") })}
              disabled={!isNew}
              placeholder="AO"
              className="font-mono text-[12px]"
            />
          </Field>
        </div>
        <Field label="Category" htmlFor="t-category">
          <Input
            id="t-category"
            value={form.category}
            onChange={(e) => set({ category: e.target.value })}
            list="t-categories"
            placeholder="IV Drip"
          />
          <datalist id="t-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>

        <div className="flex items-start gap-3 rounded-lg bg-subtle px-3 py-2.5">
          <Switch id="t-do" checked={form.requiresDo} onChange={(requiresDo) => set({ requiresDo })} />
          <label htmlFor="t-do" className="text-[12.5px] leading-snug">
            <span className="font-medium text-ink">Needs a DO</span>
            <span className="block text-ink-3">
              On: the recon expects a delivered DO line for every visit. Off: never flagged (consultations).
            </span>
          </label>
        </div>

        <Field
          label="DO product codes"
          htmlFor="t-products"
          hint="Product codes in the Issue DO Listing that prove this treatment was delivered."
        >
          <TagInput id="t-products" value={form.productCodes} onChange={(productCodes) => set({ productCodes })} transform={upper} placeholder="HP1016" mono />
        </Field>
        <Field
          label="Also accept (different product keyed)"
          htmlFor="t-related"
          hint="A DO under one of these is reported as NOT TALLY rather than NO DO."
        >
          <TagInput
            id="t-related"
            value={form.relatedProductCodes}
            onChange={(relatedProductCodes) => set({ relatedProductCodes })}
            transform={upper}
            placeholder="HP1030"
            mono
          />
        </Field>
        <Field label="Staff also write" htmlFor="t-aliases" hint="Abbreviations and spellings. MJ AI and the sheet import read these.">
          <TagInput
            id="t-aliases"
            value={form.aliases}
            onChange={(aliases) => set({ aliases })}
            transform={(s) => s.toLowerCase()}
            placeholder="ao, aot, antioxidant drip"
          />
        </Field>
        <Field label="Notes" htmlFor="t-notes">
          <Textarea id="t-notes" value={form.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} className="min-h-14" />
        </Field>
        {!isNew ? (
          <div className="flex items-center gap-3">
            <Switch id="t-active" checked={form.active} onChange={(active) => set({ active })} />
            <label htmlFor="t-active" className="text-[12.5px] text-ink">
              In use <span className="text-ink-3">(switch off to hide it from new bookings; history keeps it)</span>
            </label>
          </div>
        ) : null}
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button variant="primary" onClick={save} disabled={pending || !form.name.trim() || !form.code.trim()}>
          {pending ? <Spinner /> : null}
          {isNew ? "Add treatment" : "Save"}
        </Button>
      </DialogFooter>
    </>
  );
}

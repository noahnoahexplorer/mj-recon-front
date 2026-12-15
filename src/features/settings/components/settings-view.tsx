"use client";

import { CircleAlert, Pencil, Plus, RotateCcw, ShieldCheck } from "lucide-react";
import { useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";

import { Badge, HueDot } from "@/components/ui/badge";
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
import { Field, Input } from "@/components/ui/input";
import { Spark, Spinner } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { TagInput } from "@/components/ui/tag-input";
import type { SettingsOverrides } from "@/features/reference/engine";
import { DOCTOR_HUES, type Doctor } from "@/features/reference/types";
import { RoomsSection } from "@/features/rooms/components/rooms-settings";
import type { Room, RoomRules } from "@/features/rooms/types";
import { cn } from "@/lib/utils";
import { saveDoctorAction, saveReconRulesAction } from "../actions";

export type RuleValues = Required<SettingsOverrides>;

type DoctorDraft = { id: number | null; name: string; color: (typeof DOCTOR_HUES)[number]; sortOrder: number; active: boolean };

function Section({ title, description, action, children }: { title: string; description: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-surface shadow-xs">
      <header className="flex items-start gap-3 border-b border-line px-4 py-3.5">
        <div className="min-w-0 flex-1">
          <h2 className="text-[14px] font-semibold text-ink">{title}</h2>
          <p className="mt-0.5 text-[12.5px] leading-snug text-ink-3">{description}</p>
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

export function SettingsView({
  doctors,
  rooms,
  roomRules,
  rules,
  defaults,
  ai,
}: {
  doctors: Doctor[];
  rooms: Room[];
  roomRules: RoomRules;
  /** Current values (defaults with the admin's overrides applied). */
  rules: RuleValues;
  defaults: RuleValues;
  ai: { enabled: boolean; model: string; parseModel: string };
}) {
  const [editingDoctor, setEditingDoctor] = useState<DoctorDraft | null>(null);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[820px] flex-col gap-5 px-4 py-5 sm:px-6">
        <header>
          <h1 className="title text-[30px] text-ink">Settings</h1>
          <p className="mt-1.5 text-[13.5px] text-ink-3">Doctor lists, rooms and the rules the reconciliation follows.</p>
        </header>

        <Section
          title="Doctors"
          description="One column per list on the schedule, in this order. MJ AI picks from these names when it reads a booking."
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                setEditingDoctor({
                  id: null,
                  name: "",
                  color: "slate",
                  sortOrder: Math.max(0, ...doctors.map((d) => d.sortOrder)) + 1,
                  active: true,
                })
              }
            >
              <Plus />
              Add
            </Button>
          }
        >
          <ul>
            {doctors.map((d) => (
              <li key={d.id} data-hue={d.color} className={cn("flex items-center gap-3 border-b border-line/70 px-4 py-2.5 last:border-b-0", !d.active && "opacity-55")}>
                <HueDot className="size-2.5" />
                <span className="min-w-0 flex-1 text-[13px] font-medium text-ink">{d.name}</span>
                {d.active ? null : <Badge>Off</Badge>}
                <span className="tnum text-[12px] text-ink-3">Position {d.sortOrder}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setEditingDoctor({
                      id: d.id,
                      name: d.name,
                      color: (DOCTOR_HUES as readonly string[]).includes(d.color) ? (d.color as DoctorDraft["color"]) : "slate",
                      sortOrder: d.sortOrder,
                      active: d.active,
                    })
                  }
                >
                  <Pencil />
                  Edit
                </Button>
              </li>
            ))}
          </ul>
        </Section>

        <RoomsSection rooms={rooms} rules={roomRules} />

        <RulesSection key={JSON.stringify(rules)} rules={rules} defaults={defaults} />

        <Section title="MJ AI" description="What the AI does here, and what it never sees. It runs on Claude, by Anthropic.">
          <div className="flex flex-col gap-3 px-4 py-3.5 text-[12.5px] leading-relaxed text-ink-2">
            <p className="flex flex-wrap items-center gap-2">
              <Spark className="size-4" />
              {ai.enabled ? (
                <>
                  <Badge tone="ok">Connected</Badge>
                  <span>Bookings</span>
                  <span className="font-mono text-[12px] text-ink">{ai.parseModel}</span>
                  <span>· Questions and matches</span>
                  <span className="font-mono text-[12px] text-ink">{ai.model}</span>
                </>
              ) : (
                <>
                  <Badge tone="warn">Not set up</Badge>
                  <span>Add ANTHROPIC_API_KEY to the server&apos;s environment. Until then typed bookings are refused; file imports and the recon still work.</span>
                </>
              )}
            </p>
            <ul className="flex flex-col gap-1.5">
              <li className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-ok" />
                MJ AI reads typed bookings, applies changes you describe, suggests likely name matches and answers questions. Every result is shown to a person before anything is saved.
              </li>
              <li className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-ok" />
                NRIC, passport and phone numbers are replaced with placeholders before text leaves this server.
              </li>
              <li className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-ok" />
                The matching itself is rule-based: the same data always gives the same recon. MJ AI never decides a result.
              </li>
            </ul>
          </div>
        </Section>
      </div>

      <Dialog open={!!editingDoctor} onOpenChange={(open) => (open ? null : setEditingDoctor(null))}>
        <DialogContent className="max-w-[420px]">
          {editingDoctor ? <DoctorForm key={editingDoctor.id ?? "new"} initial={editingDoctor} onClose={() => setEditingDoctor(null)} /> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DoctorForm({ initial, onClose }: { initial: DoctorDraft; onClose: () => void }) {
  const [form, setForm] = useState(initial);
  const [pending, start] = useTransition();
  const isNew = initial.id === null;

  function save() {
    start(async () => {
      const res = await saveDoctorAction(form);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(isNew ? "Doctor added" : "Doctor saved");
      onClose();
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{isNew ? "Add a doctor list" : initial.name}</DialogTitle>
        <DialogDescription>
          {isNew
            ? "Names starting with “Dr ” are recognised in messages by their last word."
            : "Renaming changes the list from now on. Past appointments keep the name they were booked under."}
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="flex flex-col gap-3.5">
        <Field label="Name" htmlFor="doc-name">
          <Input id="doc-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Dr Lee" autoFocus={isNew} />
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] font-medium text-ink-2">Colour</span>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Colour">
            {DOCTOR_HUES.map((hue) => (
              <button
                key={hue}
                type="button"
                role="radio"
                aria-checked={form.color === hue}
                aria-label={hue}
                data-hue={hue}
                onClick={() => setForm({ ...form, color: hue })}
                className={cn(
                  "flex size-7 items-center justify-center rounded-full border transition-shadow",
                  form.color === hue ? "border-(--hue) ring-2 ring-(--hue)/30" : "border-line hover:border-line-strong",
                )}
              >
                <span className="size-3.5 rounded-full bg-(--hue)" />
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Position on the schedule" htmlFor="doc-order" hint="Lower numbers come first.">
            <Input
              id="doc-order"
              type="number"
              min={0}
              max={999}
              value={form.sortOrder}
              onChange={(e) => setForm({ ...form, sortOrder: Math.max(0, Math.min(999, Number(e.target.value) || 0)) })}
            />
          </Field>
          {!isNew ? (
            <div className="flex items-center gap-3 pt-5">
              <Switch id="doc-active" checked={form.active} onChange={(active) => setForm({ ...form, active })} />
              <label htmlFor="doc-active" className="text-[12.5px] text-ink">
                In use
              </label>
            </div>
          ) : null}
        </div>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button variant="primary" onClick={save} disabled={pending || !form.name.trim()}>
          {pending ? <Spinner /> : null}
          {isNew ? "Add" : "Save"}
        </Button>
      </DialogFooter>
    </>
  );
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function RulesSection({ rules, defaults }: { rules: RuleValues; defaults: RuleValues }) {
  const [form, setForm] = useState<RuleValues>(rules);
  const [pending, start] = useTransition();
  const set = (patch: Partial<RuleValues>) => setForm((f) => ({ ...f, ...patch }));
  const dirty = !same(form, rules);
  const custom = !same(form, defaults);
  const upper = (s: string) => s.toUpperCase();

  function save(values: RuleValues) {
    start(async () => {
      // Store only what differs from the defaults, so a future change of a default still applies.
      const overrides = Object.fromEntries(
        (Object.keys(values) as (keyof RuleValues)[]).filter((k) => !same(values[k], defaults[k])).map((k) => [k, values[k]]),
      );
      const res = await saveReconRulesAction(overrides);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Recon rules saved", { description: "They apply from the next recon run." });
    });
  }

  const days = (key: "matchLateDays" | "matchEarlyDaysSingle" | "matchEarlyDaysPackage" | "duplicateWindowDays", label: string, hint: string) => (
    <Field label={label} htmlFor={`rule-${key}`} hint={`${hint} Default ${defaults[key]}.`}>
      <Input
        id={`rule-${key}`}
        type="number"
        min={0}
        max={730}
        value={form[key]}
        onChange={(e) => set({ [key]: Math.max(0, Math.min(730, Math.round(Number(e.target.value) || 0))) })}
        className="tnum w-28"
      />
    </Field>
  );

  return (
    <Section
      title="Recon rules"
      description="The assumptions behind every result. They came from the October 2026 data; change them here when the business confirms otherwise."
    >
      <div className="flex flex-col gap-4 px-4 py-4">
        <Field
          label="Tags billed in another system"
          htmlFor="rule-tags"
          hint="Appointments with one of these tags are not checked against this DO listing."
        >
          <TagInput id="rule-tags" value={form.outOfScopeTags} onChange={(outOfScopeTags) => set({ outOfScopeTags })} transform={upper} placeholder="MJO" />
        </Field>
        {form.outOfScopeTags.includes("MJO") ? (
          <p className="-mt-2 flex items-start gap-2 rounded-lg bg-warn-soft px-3 py-2 text-[12.5px] leading-snug text-warn-ink">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
            MJO is an assumption, not yet confirmed: none of the October MJO appointments appear in the listing. If MJO is
            billed in this system after all, remove the tag and those treatments will be checked.
          </p>
        ) : null}
        <Field
          label="This outlet's document prefixes"
          htmlFor="rule-prefix"
          hint="A DO or bill number starting with one of these belongs to the uploaded listing. Other prefixes mean another outlet."
        >
          <TagInput id="rule-prefix" value={form.homeDocPrefixes} onChange={(homeDocPrefixes) => set({ homeDocPrefixes })} transform={upper} placeholder="HSCMW-KPMG" mono />
        </Field>
        <Field
          label="Words that mean another outlet"
          htmlFor="rule-words"
          hint="Found in the package, remarks or agent: the package was sold elsewhere, so it is not checked here."
        >
          <TagInput
            id="rule-words"
            value={form.otherOutletKeywords}
            onChange={(otherOutletKeywords) => set({ otherOutletKeywords })}
            transform={(s) => s.toLowerCase()}
            placeholder="tresure"
          />
        </Field>
        <Field
          label="Product code prefixes that are treatments"
          htmlFor="rule-products"
          hint="DO lines with other prefixes are retail items and never expect an appointment."
        >
          <TagInput
            id="rule-products"
            value={form.treatmentProductPrefixes}
            onChange={(treatmentProductPrefixes) => set({ treatmentProductPrefixes })}
            transform={upper}
            placeholder="HP"
            mono
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          {days("matchLateDays", "DO keyed up to (days after the visit)", "CS may key the DO a little after the treatment.")}
          {days("matchEarlyDaysSingle", "Single bill up to (days before)", "A one-off bill keyed ahead of the visit.")}
          {days("matchEarlyDaysPackage", "Package bought up to (days before)", "How far back a package purchase may be.")}
          {days("duplicateWindowDays", "Possible duplicate within (days)", "Same customer and treatment this close together.")}
        </div>
      </div>
      <footer className="flex items-center gap-2 border-t border-line bg-subtle/60 px-4 py-3">
        <Button
          variant="ghost"
          size="sm"
          disabled={pending || !custom}
          onClick={() => {
            setForm(defaults);
            save(defaults);
          }}
        >
          <RotateCcw />
          Back to defaults
        </Button>
        <Button variant="primary" className="ml-auto" disabled={pending || !dirty} onClick={() => save(form)}>
          {pending ? <Spinner /> : null}
          Save rules
        </Button>
      </footer>
    </Section>
  );
}

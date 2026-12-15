"use client";

import { Check, CircleAlert, Plus } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/misc";
import { saveAppointmentsAction } from "@/features/appointments/actions";
import { draftBlockers, emptyDraft } from "@/features/appointments/draft";
import type { ApptDraft } from "@/features/appointments/types";
import { DraftCard } from "@/features/intake/components/draft-card";
import { formatDay, type IsoDate } from "@/lib/dates";
import { plural } from "@/lib/utils";
import { useAgent } from "../context";

/** Keying one in by hand: the same card and form the AI drafts use, starting empty. */
export function ManualBookingDialog() {
  const agent = useAgent();
  return (
    <Dialog open={agent.manual.open} onOpenChange={(open) => (open ? null : agent.closeManual())}>
      <DialogContent className="flex max-w-[640px] flex-col overflow-hidden desktop:max-h-[min(88vh,860px)]">
        <ManualBody key={agent.manual.seq} date={agent.manual.date} onClose={agent.closeManual} />
      </DialogContent>
    </Dialog>
  );
}

function ManualBody({ date, onClose }: { date: IsoDate; onClose: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const [drafts, setDrafts] = useState<ApptDraft[]>(() => [emptyDraft({ date })]);
  const [saving, startSaving] = useTransition();
  const blocked = drafts.filter((d) => draftBlockers(d).length > 0).length;

  function save() {
    startSaving(async () => {
      const res = await saveAppointmentsAction(drafts, "human");
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const { ids, dates } = res.data;
      const first = [...dates].sort()[0];
      toast.success(`${plural(ids.length, "appointment")} saved`, {
        description: dates.length === 1 ? formatDay(first) : `${dates.length} days`,
      });
      onClose();
      if (pathname.startsWith("/schedule")) router.push(`/schedule?date=${first}&hl=${ids.join(".")}`);
    });
  }

  return (
    <>
      <header className="shrink-0 px-5 pb-3 pt-5 pr-14 mobile:pt-1">
        <DialogTitle>{drafts.length > 1 ? `${drafts.length} new appointments` : "New appointment"}</DialogTitle>
        <DialogDescription className="mt-1">Fill in the details. Nothing is saved until you press Save.</DialogDescription>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto bg-subtle/60 p-3">
        {drafts.map((d, i) => (
          <DraftCard
            key={d.key}
            draft={d}
            index={i}
            total={drafts.length}
            defaultOpen
            onChange={(next) => setDrafts((list) => list.map((x) => (x.key === d.key ? next : x)))}
            onRemove={() => {
              const rest = drafts.filter((x) => x.key !== d.key);
              if (rest.length === 0) onClose();
              else setDrafts(rest);
            }}
          />
        ))}
        <button
          type="button"
          onClick={() =>
            setDrafts((list) => [
              ...list,
              emptyDraft({
                date: list.at(-1)?.date ?? date,
                doctor: list.at(-1)?.doctor ?? null,
                listDoctor: list.at(-1)?.listDoctor ?? null,
              }),
            ])
          }
          className="flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong text-[13px] font-medium text-ink-2 transition-colors hover:border-ink-3 hover:bg-surface hover:text-ink"
        >
          <Plus className="size-4" />
          Add another
        </button>
      </div>

      <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line px-4 py-3">
        {blocked ? (
          <span className="mr-auto flex items-center gap-1.5 text-[12.5px] text-warn-ink">
            <CircleAlert className="size-3.5" />
            {blocked === 1 ? "1 still needs a name, date or doctor" : `${blocked} still need a name, date or doctor`}
          </span>
        ) : null}
        <Button variant="ghost" onClick={onClose} disabled={saving}>
          Discard
        </Button>
        <Button variant="primary" onClick={save} disabled={saving || blocked > 0}>
          {saving ? <Spinner /> : <Check strokeWidth={2.6} />}
          Save {drafts.length > 1 ? `${drafts.length} appointments` : "appointment"}
        </Button>
      </footer>
    </>
  );
}

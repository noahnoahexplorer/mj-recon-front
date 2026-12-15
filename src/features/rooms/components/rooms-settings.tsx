"use client";

import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { deleteRoomAction, saveRoomAction, saveRoomRulesAction } from "../actions";
import type { Room, RoomRules } from "../types";

type RoomDraft = { id: number | null; name: string; pax: string; note: string; sortOrder: number; active: boolean };

const toDraft = (r: Room): RoomDraft => ({
  id: r.id,
  name: r.name,
  pax: r.pax === null ? "" : String(r.pax),
  note: r.note,
  sortOrder: r.sortOrder,
  active: r.active,
});

/** "" -> no limit; otherwise a whole number from 1 to 99, or NaN when it is not one. */
function paxOf(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isInteger(n) && n >= 1 && n <= 99 ? n : Number.NaN;
}

/**
 * Settings: the room list (any names, any number of rooms, a pax each, in board order) and the two
 * room rules. Nothing about rooms lives in the code.
 */
export function RoomsSection({ rooms, rules }: { rooms: Room[]; rules: RoomRules }) {
  const [editing, setEditing] = useState<RoomDraft | null>(null);
  const [moving, startMove] = useTransition();

  /** Swap two neighbours' places in the list. */
  function move(index: number, by: -1 | 1) {
    const a = rooms[index];
    const b = rooms[index + by];
    if (!a || !b) return;
    // Equal positions (rooms added in one go) would swap to the same order: spread them first.
    const [first, second] = a.sortOrder === b.sortOrder ? [index + 1 + by, index + 1] : [b.sortOrder, a.sortOrder];
    startMove(async () => {
      const one = await saveRoomAction({ ...a, sortOrder: first });
      const two = one.ok ? await saveRoomAction({ ...b, sortOrder: second }) : one;
      if (!two.ok) toast.error(two.error);
    });
  }

  return (
    <>
      <section className="rounded-xl border border-line bg-surface shadow-xs">
        <header className="flex items-start gap-3 border-b border-line px-4 py-3.5">
          <div className="min-w-0 flex-1">
            <h2 className="text-[14px] font-semibold text-ink">Rooms</h2>
            <p className="mt-0.5 text-[12.5px] leading-snug text-ink-3">
              The rooms a booking can be put in, in the order the room board shows them. Name them any way you like and
              set how many people each one takes.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              setEditing({ id: null, name: "", pax: "", note: "", sortOrder: Math.max(0, ...rooms.map((r) => r.sortOrder)) + 1, active: true })
            }
          >
            <Plus />
            Add
          </Button>
        </header>
        {rooms.length === 0 ? (
          <p className="px-4 py-6 text-center text-[13px] text-ink-3">No rooms yet. Add the first one.</p>
        ) : (
          <ul className={cn(moving && "opacity-60")}>
            {rooms.map((r, i) => (
              <li key={r.id} className={cn("flex items-center gap-2 border-b border-line/70 py-1.5 pl-2 pr-3 last:border-b-0", !r.active && "opacity-55")}>
                <span className="flex shrink-0">
                  <Button variant="ghost" size="icon-sm" disabled={moving || i === 0} onClick={() => move(i, -1)} aria-label={`Move ${r.name} up`}>
                    <ArrowUp />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={moving || i === rooms.length - 1}
                    onClick={() => move(i, 1)}
                    aria-label={`Move ${r.name} down`}
                  >
                    <ArrowDown />
                  </Button>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-ink">{r.name}</span>
                  {r.note ? <span className="block truncate text-[12px] text-ink-3">{r.note}</span> : null}
                </span>
                {r.active ? null : <Badge>Off</Badge>}
                {r.pax === null ? (
                  <span className="text-[12px] text-warn-ink">Pax not set</span>
                ) : (
                  <span className="tnum text-[12.5px] text-ink-2">{r.pax} pax</span>
                )}
                <Button variant="ghost" size="sm" onClick={() => setEditing(toDraft(r))}>
                  <Pencil />
                  Edit
                </Button>
              </li>
            ))}
          </ul>
        )}
        <RoomRulesForm key={`${rules.oneGroup}:${rules.defaultMinutes}`} rules={rules} />
      </section>

      <Dialog open={!!editing} onOpenChange={(open) => (open ? null : setEditing(null))}>
        <DialogContent className="max-w-[420px]">
          {editing ? <RoomForm key={editing.id ?? "new"} initial={editing} onClose={() => setEditing(null)} /> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function RoomForm({ initial, onClose }: { initial: RoomDraft; onClose: () => void }) {
  const [form, setForm] = useState(initial);
  const [pending, start] = useTransition();
  const isNew = initial.id === null;
  const pax = paxOf(form.pax);
  const paxBad = Number.isNaN(pax);

  function save() {
    start(async () => {
      const res = await saveRoomAction({ ...form, pax });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(isNew ? "Room added" : "Room saved");
      onClose();
    });
  }

  function remove() {
    if (initial.id === null) return;
    const roomId = initial.id;
    start(async () => {
      const res = await deleteRoomAction(roomId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`${initial.name} deleted`);
      onClose();
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{isNew ? "Add a room" : initial.name}</DialogTitle>
        <DialogDescription>
          {isNew
            ? "It appears on the room board and in the room picker straight away."
            : "A new name follows the room onto every booking, past and future."}
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="flex flex-col gap-3.5">
        <Field label="Name" htmlFor="room-name">
          <Input id="room-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="VIP 6" autoFocus={isNew} autoComplete="off" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Pax"
            htmlFor="room-pax"
            hint={paxBad ? undefined : "People at one time. Empty = no limit."}
            error={paxBad ? "A whole number from 1 to 99." : undefined}
          >
            <Input
              id="room-pax"
              inputMode="numeric"
              value={form.pax}
              onChange={(e) => setForm({ ...form, pax: e.target.value })}
              aria-invalid={paxBad || undefined}
              placeholder="2"
              className="tnum"
              autoComplete="off"
            />
          </Field>
          <Field label="Position in the list" htmlFor="room-order" hint="Lower numbers come first.">
            <Input
              id="room-order"
              type="number"
              min={0}
              max={999}
              value={form.sortOrder}
              onChange={(e) => setForm({ ...form, sortOrder: Math.max(0, Math.min(999, Math.round(Number(e.target.value) || 0))) })}
              className="tnum"
            />
          </Field>
        </div>
        <Field label="Note" htmlFor="room-note" hint="Optional, for staff: “bed”, “sofa”, “upstairs”.">
          <Input id="room-note" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={80} autoComplete="off" />
        </Field>
        {!isNew ? (
          <div className="flex items-start gap-3">
            <Switch id="room-active" checked={form.active} onChange={(active) => setForm({ ...form, active })} />
            <label htmlFor="room-active" className="text-[12.5px] leading-snug text-ink">
              In use
              <span className="block text-ink-3">Switched off, it can no longer be chosen. Its past bookings stay as they are.</span>
            </label>
          </div>
        ) : null}
      </DialogBody>
      <DialogFooter>
        {!isNew ? (
          <Button variant="danger-ghost" className="mr-auto" onClick={remove} disabled={pending}>
            <Trash2 />
            Delete
          </Button>
        ) : null}
        <Button variant="ghost" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button variant="primary" onClick={save} disabled={pending || !form.name.trim() || paxBad}>
          {pending ? <Spinner /> : null}
          {isNew ? "Add" : "Save"}
        </Button>
      </DialogFooter>
    </>
  );
}

function RoomRulesForm({ rules }: { rules: RoomRules }) {
  const [form, setForm] = useState({ oneGroup: rules.oneGroup, minutes: String(rules.defaultMinutes) });
  const [pending, start] = useTransition();
  const minutes = Number(form.minutes);
  const bad = !Number.isInteger(minutes) || minutes < 5 || minutes > 720;
  const dirty = form.oneGroup !== rules.oneGroup || minutes !== rules.defaultMinutes;

  function save() {
    start(async () => {
      const res = await saveRoomRulesAction({ oneGroup: form.oneGroup, defaultMinutes: minutes });
      if (res.ok) toast.success("Room rules saved");
      else toast.error(res.error);
    });
  }

  return (
    <div className="flex flex-col gap-4 border-t border-line bg-subtle/60 px-4 py-4">
      <div className="flex items-start gap-3">
        <Switch id="rule-one-group" checked={form.oneGroup} onChange={(oneGroup) => setForm({ ...form, oneGroup })} />
        <label htmlFor="rule-one-group" className="text-[12.5px] leading-snug text-ink">
          <span className="font-medium">One group per room at a time</span>
          <span className="block text-ink-3">
            A second group cannot be booked into a room that is taken. People who come together are one group and share
            the room, up to its pax.
          </span>
        </label>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Field
          label="A booking with no end time holds its room for (minutes)"
          htmlFor="rule-room-minutes"
          hint={bad ? undefined : "Used to tell when the room is free again. Set an end time on a booking that runs longer or shorter."}
          error={bad ? "Between 5 and 720 minutes." : undefined}
          className="min-w-0 flex-1"
        >
          <Input
            id="rule-room-minutes"
            inputMode="numeric"
            value={form.minutes}
            onChange={(e) => setForm({ ...form, minutes: e.target.value })}
            aria-invalid={bad || undefined}
            className="tnum w-28"
          />
        </Field>
        <Button variant="primary" disabled={pending || !dirty || bad} onClick={save}>
          {pending ? <Spinner /> : null}
          Save room rules
        </Button>
      </div>
    </div>
  );
}

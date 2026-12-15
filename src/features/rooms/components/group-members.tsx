"use client";

import { Users } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/misc";
import { listDayAction } from "@/features/appointments/actions";
import { useApptSheet } from "@/features/appointments/sheet-context";
import type { Appointment } from "@/features/appointments/types";
import { setGroupAction } from "../actions";

/**
 * Who a booking comes with (the people it may share a room with), each a tap away, and the way
 * out of the group. Reads the day's bookings when shown, so it is only mounted for grouped ones.
 */
export function GroupMembers({ appt, canEdit, onChanged }: { appt: Appointment; canEdit: boolean; onChanged?: () => void }) {
  const sheet = useApptSheet();
  const [mates, setMates] = useState<Appointment[] | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let stale = false;
    void listDayAction(appt.date).then((res) => {
      if (!stale) setMates(res.ok ? res.data.filter((a) => a.groupId === appt.groupId && a.id !== appt.id) : []);
    });
    return () => {
      stale = true;
    };
  }, [appt.date, appt.groupId, appt.id]);

  function leave() {
    start(async () => {
      const res = await setGroupAction(appt.id, null);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`${appt.customerName} now comes alone`);
      onChanged?.();
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
      <Users className="size-3.5 shrink-0 text-ink-3" />
      {mates === null ? (
        <Spinner />
      ) : mates.length === 0 ? (
        <span className="text-ink-3">Nobody else in this group on this day.</span>
      ) : (
        mates.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => sheet.open(m)}
            className="rounded-full bg-ink/[0.055] px-2 py-0.5 text-[12.5px] font-medium text-ink hover:bg-ink/[0.09]"
          >
            {m.customerName}
          </button>
        ))
      )}
      {canEdit ? (
        <Button variant="ghost" size="xs" className="ml-auto" disabled={pending} onClick={leave}>
          {pending ? <Spinner /> : null}
          Comes alone
        </Button>
      ) : null}
    </div>
  );
}

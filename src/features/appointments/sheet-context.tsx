"use client";

import { createContext, use, useCallback, useMemo, useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";

import { getAppointmentAction, setStatusAction } from "./actions";
import { ApptDrawer } from "./components/appt-drawer";
import type { Appointment, ApptStatus } from "./types";

type SheetApi = {
  /** Open an appointment from anywhere: a card on the board, a row in the chat, a recon line. */
  open: (target: Appointment | number) => void;
  close: () => void;
  /** The appointment currently open (to mark it selected in a list). */
  openId: number | null;
  /** Change a status with the same instant feedback the sheet gives. */
  setStatus: (id: number, status: ApptStatus) => void;
};

const SheetContext = createContext<SheetApi | null>(null);

/**
 * One appointment sheet for the whole app. Whoever opens it passes what it already has (shown
 * instantly) or just the number (loaded); after every change the sheet reads the appointment
 * again, so it is always the saved truth and never a copy that went stale.
 */
export function ApptSheetProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ id: number; appt: Appointment | null } | null>(null);
  const [, startTransition] = useTransition();

  const reload = useCallback(async (id: number) => {
    const res = await getAppointmentAction(id);
    if (!res.ok) {
      toast.error(res.error);
      setState((s) => (s && s.id === id && !s.appt ? null : s));
      return;
    }
    setState((s) => (s && s.id === id ? { id, appt: res.data } : s));
  }, []);

  const open = useCallback(
    (target: Appointment | number) => {
      if (typeof target === "number") {
        setState({ id: target, appt: null });
        void reload(target);
      } else {
        setState({ id: target.id, appt: target });
      }
    },
    [reload],
  );

  const close = useCallback(() => setState(null), []);

  const setStatus = useCallback(
    (id: number, status: ApptStatus) => {
      // Show it at once; the server's answer follows.
      setState((s) => (s && s.id === id && s.appt ? { id, appt: { ...s.appt, status } } : s));
      startTransition(async () => {
        const res = await setStatusAction(id, status);
        if (!res.ok) toast.error(res.error);
        await reload(id);
      });
    },
    [reload],
  );

  const value = useMemo(() => ({ open, close, openId: state?.id ?? null, setStatus }), [open, close, state?.id, setStatus]);

  return (
    <SheetContext value={value}>
      {children}
      <ApptDrawer
        appt={state?.appt ?? null}
        loading={!!state && !state.appt}
        onClose={close}
        onStatus={setStatus}
        onChanged={() => (state ? void reload(state.id) : undefined)}
      />
    </SheetContext>
  );
}

export function useApptSheet(): SheetApi {
  const ctx = use(SheetContext);
  if (!ctx) throw new Error("useApptSheet must be used inside <ApptSheetProvider>");
  return ctx;
}

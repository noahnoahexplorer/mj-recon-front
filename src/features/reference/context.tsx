"use client";

import { createContext, use, useMemo, type ReactNode } from "react";

import type { SessionUser } from "@/features/auth/permissions";
import type { Room, RoomRules } from "@/features/rooms/types";
import type { IsoDate } from "@/lib/dates";
import type { Doctor, Treatment } from "./types";

type AppContextValue = {
  user: SessionUser;
  /** Today in the clinic's time zone, decided by the server for this render. */
  today: IsoDate;
  /** The hour (0-23) in the clinic's time zone at that moment: for "Good morning". */
  hour: number;
  doctors: Doctor[];
  treatments: Treatment[];
  /** Every room in board order, switched-off ones included (they still show on old bookings). */
  rooms: Room[];
  roomRules: RoomRules;
  treatmentByCode: Map<string, Treatment>;
  doctorByName: Map<string, Doctor>;
  roomById: Map<number, Room>;
};

const AppContext = createContext<AppContextValue | null>(null);

/** Session + reference data shared by every screen inside the app shell. */
export function AppProvider({
  user,
  today,
  hour,
  doctors,
  treatments,
  rooms,
  roomRules,
  children,
}: {
  user: SessionUser;
  today: IsoDate;
  hour: number;
  doctors: Doctor[];
  treatments: Treatment[];
  rooms: Room[];
  roomRules: RoomRules;
  children: ReactNode;
}) {
  const value = useMemo<AppContextValue>(
    () => ({
      user,
      today,
      hour,
      doctors,
      treatments,
      rooms,
      roomRules,
      treatmentByCode: new Map(treatments.map((t) => [t.code, t])),
      doctorByName: new Map(doctors.map((d) => [d.name, d])),
      roomById: new Map(rooms.map((r) => [r.id, r])),
    }),
    [user, today, hour, doctors, treatments, rooms, roomRules],
  );
  return <AppContext value={value}>{children}</AppContext>;
}

export function useApp(): AppContextValue {
  const ctx = use(AppContext);
  if (!ctx) throw new Error("useApp must be used inside <AppProvider>");
  return ctx;
}

/** Display name of a treatment code; falls back to the code itself. */
export function useTreatmentName() {
  const { treatmentByCode } = useApp();
  return (code: string | null | undefined, raw = "") => (code ? (treatmentByCode.get(code)?.name ?? code) : raw);
}

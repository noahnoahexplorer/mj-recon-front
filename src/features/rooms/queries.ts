import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import { DEFAULT_ROOM_RULES, type Room, type RoomRules } from "./types";

/** Every room, in board order (switched-off ones included). Read once per request. */
export const listRooms = cache(async (): Promise<Room[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("rooms")
    .select("id, name, pax, note, sort_order, active")
    .order("sort_order")
    .order("id");
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    pax: r.pax,
    note: r.note,
    sortOrder: r.sort_order,
    active: r.active,
  }));
});

/** The room rules (defaults where the admin has not set one). Same reading as the database's own. */
export const getRoomRules = cache(async (): Promise<RoomRules> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("app_settings").select("room_rules").maybeSingle();
  if (error) throw new Error(error.message);
  const raw = (data?.room_rules ?? {}) as { one_group?: unknown; default_minutes?: unknown };
  const minutes = Number(raw.default_minutes);
  return {
    oneGroup: typeof raw.one_group === "boolean" ? raw.one_group : DEFAULT_ROOM_RULES.oneGroup,
    defaultMinutes: Number.isFinite(minutes) && minutes > 0 ? Math.min(Math.max(Math.round(minutes), 5), 720) : DEFAULT_ROOM_RULES.defaultMinutes,
  };
});

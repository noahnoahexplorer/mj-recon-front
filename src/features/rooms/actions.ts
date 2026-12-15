"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { can } from "@/features/auth/permissions";
import { getSessionUser } from "@/features/auth/session";
import { describeError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/utils";

const SIGNED_OUT = "Your session has ended. Please sign in again.";
const id = z.number().int().positive();

const roomSchema = z.object({
  id: id.nullable(),
  name: z.string().trim().min(1, "Enter a name").max(40),
  pax: z.number().int().min(1, "Pax must be at least 1").max(99).nullable(),
  note: z.string().trim().max(80),
  sortOrder: z.number().int().min(0).max(999),
  active: z.boolean(),
});

/** Add or change a room (its name, pax, place in the list, and whether it is in use). */
export async function saveRoomAction(input: z.input<typeof roomSchema>): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "admin")) return fail("Only an admin can change the room list.");
  const parsed = roomSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form and try again.");
  const r = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("upsert_room", {
    p_id: r.id as never,
    p_name: r.name,
    p_pax: r.pax as never,
    p_note: r.note,
    p_sort_order: r.sortOrder,
    p_active: r.active,
  });
  if (error) return fail(describeError(error, "upsert_room"));
  refresh();
  return ok();
}

/** Only a room no booking has used can be deleted; the database says so otherwise. */
export async function deleteRoomAction(roomId: number): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "admin")) return fail("Only an admin can change the room list.");
  if (!id.safeParse(roomId).success) return fail("Unknown room.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_room", { p_id: roomId });
  if (error) return fail(describeError(error, "delete_room"));
  refresh();
  return ok();
}

const rulesSchema = z.object({ oneGroup: z.boolean(), defaultMinutes: z.number().int().min(5).max(720) });

export async function saveRoomRulesAction(input: z.input<typeof rulesSchema>): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "admin")) return fail("Only an admin can change the room rules.");
  const parsed = rulesSchema.safeParse(input);
  if (!parsed.success) return fail("The usual length must be between 5 minutes and 12 hours.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_room_rules", {
    p_one_group: parsed.data.oneGroup,
    p_default_minutes: parsed.data.defaultMinutes,
  });
  if (error) return fail(describeError(error, "update_room_rules"));
  refresh();
  return ok();
}

/**
 * Put a booking in a room, or take it out (roomId null). `joinWith` is a booking already in that
 * room which this one comes with: the two then count as one group. The database applies the room
 * rules and refuses with a sentence for staff when the room is taken or too small.
 */
export async function assignRoomAction(
  apptId: number,
  roomId: number | null,
  joinWith: number | null = null,
  source: "human" | "ai" = "human",
): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "key")) return fail("Your role can't change an appointment's room.");
  if (!id.safeParse(apptId).success || !id.nullable().safeParse(roomId).success || !id.nullable().safeParse(joinWith).success) {
    return fail("Unknown appointment or room.");
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_appointment_room", {
    p_id: apptId,
    p_room_id: roomId as never,
    p_join: joinWith as never,
    p_via: source === "ai" ? "ai" : "human",
  });
  if (error) return fail(describeError(error, "set_appointment_room"));
  refresh();
  return ok();
}

/** Say that a booking comes with another one (`withId`), or that it comes alone (`withId` null). */
export async function setGroupAction(apptId: number, withId: number | null): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "key")) return fail("Your role can't change who an appointment comes with.");
  if (!id.safeParse(apptId).success || !id.nullable().safeParse(withId).success) return fail("Unknown appointment.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_appointment_group", { p_id: apptId, p_with: withId as never });
  if (error) return fail(describeError(error, "set_appointment_group"));
  refresh();
  return ok();
}

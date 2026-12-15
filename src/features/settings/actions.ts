"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { can } from "@/features/auth/permissions";
import { getSessionUser } from "@/features/auth/session";
import { settingsOverridesSchema, type SettingsOverrides } from "@/features/reference/engine";
import { DOCTOR_HUES } from "@/features/reference/types";
import { describeError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/utils";

const SIGNED_OUT = "Your session has ended. Please sign in again.";

const doctorSchema = z.object({
  id: z.number().int().positive().nullable(),
  name: z.string().trim().min(1, "Enter a name").max(40),
  color: z.enum(DOCTOR_HUES),
  sortOrder: z.number().int().min(0).max(999),
  active: z.boolean(),
});

/** Add or change a doctor list (a column on the schedule, and a choice Claude can pick). */
export async function saveDoctorAction(input: z.input<typeof doctorSchema>): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "admin")) return fail("Only an admin can change the doctor list.");
  const parsed = doctorSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form and try again.");
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("upsert_doctor", {
    p_id: d.id as never,
    p_name: d.name,
    p_color: d.color,
    p_sort_order: d.sortOrder,
    p_active: d.active,
  });
  if (error) return fail(describeError(error, "upsert_doctor"));
  refresh();
  return ok();
}

/**
 * Save the recon rules an admin may override. Only the keys that differ from the built-in
 * defaults need to be sent; an empty object puts everything back to the defaults.
 */
export async function saveReconRulesAction(input: SettingsOverrides): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "admin")) return fail("Only an admin can change the recon rules.");
  const parsed = settingsOverridesSchema.safeParse(input);
  if (!parsed.success) return fail("One of the values is not valid. Check the form and try again.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_settings", { p_settings: parsed.data as never });
  if (error) return fail(describeError(error, "update_settings"));
  refresh();
  return ok();
}

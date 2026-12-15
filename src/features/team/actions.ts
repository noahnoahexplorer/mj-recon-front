"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { can, ROLES } from "@/features/auth/permissions";
import { getSessionUser } from "@/features/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { describeError } from "@/lib/supabase/errors";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/utils";

const SIGNED_OUT = "Your session has ended. Please sign in again.";
const password = z.string().min(8, "Use at least 8 characters").max(72);

const createSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(160),
  role: z.enum(ROLES),
  password,
});

/**
 * Add a staff account. Nobody can register themselves: the Auth user is created here with the
 * server-side secret key, and the role is then written through the audited database function
 * under the admin's own session.
 */
export async function createStaffAction(input: z.input<typeof createSchema>): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "admin")) return fail("Only an admin can add people.");
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form and try again.");
  const { name, email, role, password: pw } = parsed.data;

  const admin = createAdminClient();
  const created = await admin.auth.admin.createUser({
    email,
    password: pw,
    email_confirm: true,
    user_metadata: { full_name: name },
  });
  if (created.error || !created.data.user) {
    const message = created.error?.message ?? "";
    return fail(/already.*registered|exists/i.test(message) ? "Someone with that email already has an account." : "Could not create the account. Please try again.");
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_upsert_profile", {
    p_user_id: created.data.user.id,
    p_email: email,
    p_full_name: name,
    p_role: role,
    p_active: true,
  });
  if (error) {
    await admin.auth.admin.deleteUser(created.data.user.id);
    return fail(describeError(error, "admin_upsert_profile"));
  }
  refresh();
  return ok();
}

const updateSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(80),
  role: z.enum(ROLES),
  active: z.boolean(),
});

/** Change a person's name, role or whether they can sign in. The last admin cannot be removed. */
export async function updateStaffAction(input: z.input<typeof updateSchema>): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "admin")) return fail("Only an admin can change roles.");
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) return fail("Check the form and try again.");
  const { id, name, role, active } = parsed.data;
  if (id === user.id && (!active || role !== "admin")) {
    return fail("You can't remove your own admin access. Ask another admin to do it.");
  }

  const supabase = await createClient();
  const existing = await supabase.from("profiles").select("email").eq("id", id).maybeSingle();
  if (existing.error || !existing.data) return fail("That account no longer exists.");
  const { error } = await supabase.rpc("admin_upsert_profile", {
    p_user_id: id,
    p_email: existing.data.email,
    p_full_name: name,
    p_role: role,
    p_active: active,
  });
  if (error) return fail(describeError(error, "admin_upsert_profile"));
  refresh();
  return ok();
}

/** Set a new password for someone who is locked out. The admin passes it on in person. */
export async function resetPasswordAction(id: string, newPassword: string): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  if (!can(user, "admin")) return fail("Only an admin can reset passwords.");
  const parsed = password.safeParse(newPassword);
  if (!parsed.success || !z.string().uuid().safeParse(id).success) {
    return fail(parsed.success ? "Unknown account." : (parsed.error.issues[0]?.message ?? "That password is not valid."));
  }
  const admin = createAdminClient();
  const { error } = await admin.auth.admin.updateUserById(id, { password: parsed.data });
  if (error) return fail("Could not reset the password. Please try again.");
  // No database function for this one (the password lives in Auth), so the audit row is written directly.
  await admin.from("audit_log").insert({ actor: user.id, via: "human", action: "password_reset", entity: "user", entity_id: id });
  return ok();
}

/** Change your own password. */
export async function changeOwnPasswordAction(newPassword: string): Promise<ActionResult> {
  const user = await getSessionUser();
  if (!user) return fail(SIGNED_OUT);
  const parsed = password.safeParse(newPassword);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "That password is not valid.");
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data });
  if (error) return fail(error.message.includes("different") ? "Choose a password you have not used before." : "Could not change the password. Please try again.");
  return ok();
}

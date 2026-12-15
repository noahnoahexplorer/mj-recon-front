"use server";

import { timingSafeEqual } from "node:crypto";

import { redirect } from "next/navigation";

import { serverEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { needsSetup } from "./setup";

export type AuthFormState = { error?: string; values?: Record<string, string> };

/** Only same-site relative paths are accepted as a post-login destination. */
function safeNext(value: FormDataEntryValue | null): string {
  const next = typeof value === "string" ? value : "";
  return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/login") ? next : "/";
}

export async function signInAction(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) {
    return { error: "Enter your email and password.", values: { email } };
  }
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    // Same message for a wrong email and a wrong password.
    return { error: "That email and password don't match. Please try again.", values: { email } };
  }
  redirect(safeNext(formData.get("next")));
}

export async function signOutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

function codesMatch(given: string, expected: string) {
  const a = Buffer.from(given.trim().toUpperCase());
  const b = Buffer.from(expected.trim().toUpperCase());
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * First run: create the admin account. Guarded three ways: it only works while no admin exists
 * (checked again inside the database function), it needs the SETUP_CODE from the server's
 * environment, and the account is created with the server-side secret key.
 */
export async function setupAction(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const code = String(formData.get("code") ?? "");
  const values = { name, email };

  const { setupCode } = serverEnv();
  if (!setupCode) {
    return { error: "SETUP_CODE is not set on the server. Add it to .env.local and restart.", values };
  }
  if (!codesMatch(code, setupCode)) {
    return { error: "That setup code is not correct.", values };
  }
  if (!name || !email) {
    return { error: "Enter your name and email.", values };
  }
  if (password.length < 8) {
    return { error: "Choose a password with at least 8 characters.", values };
  }
  if (!(await needsSetup())) {
    return { error: "Setup is already complete. Please sign in.", values };
  }

  const admin = createAdminClient();
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: name },
  });
  if (createError || !created.user) {
    return { error: createError?.message ?? "Could not create the account.", values };
  }
  const { error: claimError } = await admin.rpc("claim_first_admin", {
    p_user_id: created.user.id,
    p_email: email,
    p_full_name: name,
  });
  if (claimError) {
    await admin.auth.admin.deleteUser(created.user.id);
    return { error: claimError.message, values };
  }

  const supabase = await createClient();
  const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
  if (signInError) redirect("/login");
  redirect("/");
}

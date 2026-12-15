import "server-only";

import { redirect } from "next/navigation";
import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import { can, isRole, type Perm, type SessionUser } from "./permissions";

type SessionState =
  | { kind: "signed-out" }
  | { kind: "no-access"; email: string }
  | { kind: "ok"; user: SessionUser };

/**
 * Who is making this request. Read once per request (React `cache`), verified with the Auth server,
 * then matched to an active staff profile. This is the Data Access Layer entry point: pages,
 * Server Functions and Route Handlers all start here.
 */
export const getSessionState = cache(async (): Promise<SessionState> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { kind: "signed-out" };

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, email, full_name, role, active")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile || !profile.active || !isRole(profile.role)) {
    return { kind: "no-access", email: user.email ?? "" };
  }
  return {
    kind: "ok",
    user: {
      id: profile.id,
      email: profile.email,
      name: profile.full_name || profile.email.split("@")[0],
      role: profile.role,
    },
  };
});

/** For pages: returns the staff member or redirects (signed out -> /login, disabled -> /no-access). */
export async function requireUser(): Promise<SessionUser> {
  const state = await getSessionState();
  if (state.kind === "signed-out") redirect("/login");
  if (state.kind === "no-access") redirect("/no-access");
  return state.user;
}

/** For pages that need a permission: staff without it are sent back home. */
export async function requirePerm(perm: Perm): Promise<SessionUser> {
  const user = await requireUser();
  if (!can(user, perm)) redirect("/");
  return user;
}

/** For Server Functions and Route Handlers: null instead of a redirect. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const state = await getSessionState();
  return state.kind === "ok" ? state.user : null;
}

import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

/** True while no active admin account exists yet (first run). */
export async function needsSetup(): Promise<boolean> {
  const admin = createAdminClient();
  const { count, error } = await admin
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .eq("role", "admin")
    .eq("active", true);
  if (error) throw new Error(`Could not check the setup state: ${error.message}`);
  return (count ?? 0) === 0;
}

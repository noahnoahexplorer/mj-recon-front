import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";

import { SUPABASE_URL, serverEnv } from "@/lib/env";
import type { Database } from "./database.types";

/**
 * Secret-key client. It bypasses row-level security, so it is used for exactly two things:
 * creating / updating Auth users (staff accounts), and the first-run admin claim.
 * Everything else must use the per-user client in `server.ts`.
 */
export function createAdminClient() {
  const { supabaseSecretKey } = serverEnv();
  if (!supabaseSecretKey) {
    throw new Error("SUPABASE_SECRET_KEY is not set");
  }
  return createSupabaseClient<Database>(SUPABASE_URL, supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

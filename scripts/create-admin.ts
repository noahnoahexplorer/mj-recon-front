/**
 * Create the first admin account from the command line (same effect as the /setup page).
 *
 *   npx tsx scripts/create-admin.ts <email> <password> "<full name>"
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY from .env.local. Only works while no
 * active admin exists; afterwards admins add people on the Team page.
 */
import { readFileSync } from "node:fs";

import { createClient } from "@supabase/supabase-js";

function loadEnv(path: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m) out[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  return out;
}

async function main() {
  const [email, password, name = "Admin"] = process.argv.slice(2);
  if (!email || !password) {
    console.error('Usage: npx tsx scripts/create-admin.ts <email> <password> "<full name>"');
    process.exit(1);
  }
  if (password.length < 8) {
    console.error("The password needs at least 8 characters.");
    process.exit(1);
  }
  const env = { ...loadEnv(".env.local"), ...process.env };
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = env.SUPABASE_SECRET_KEY;
  if (!url || !secret) {
    console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set in .env.local");
    process.exit(1);
  }
  const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

  const { count } = await admin
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .eq("role", "admin")
    .eq("active", true);
  if ((count ?? 0) > 0) {
    console.error("An admin already exists. Add more people on the Team page.");
    process.exit(1);
  }

  const { data, error } = await admin.auth.admin.createUser({
    email: email.toLowerCase(),
    password,
    email_confirm: true,
    user_metadata: { full_name: name },
  });
  if (error || !data.user) {
    console.error(`Could not create the account: ${error?.message ?? "unknown error"}`);
    process.exit(1);
  }
  const claim = await admin.rpc("claim_first_admin", {
    p_user_id: data.user.id,
    p_email: email.toLowerCase(),
    p_full_name: name,
  });
  if (claim.error) {
    await admin.auth.admin.deleteUser(data.user.id);
    console.error(`Could not make the account an admin: ${claim.error.message}`);
    process.exit(1);
  }
  console.log(`Admin account created for ${email.toLowerCase()}.`);
}

void main();

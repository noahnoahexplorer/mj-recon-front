import type { Metadata } from "next";
import { Suspense } from "react";

import { TableSkeleton } from "@/components/table-skeleton";
import { isRole } from "@/features/auth/permissions";
import { requirePerm } from "@/features/auth/session";
import { TeamView, type StaffMember } from "@/features/team/components/team-view";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Team" };

export default function TeamPage() {
  return (
    <Suspense fallback={<TableSkeleton label="Loading the team" rows={5} />}>
      <TeamData />
    </Suspense>
  );
}

async function TeamData() {
  await requirePerm("admin");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, full_name, role, active, created_at")
    .order("active", { ascending: false })
    .order("created_at");
  if (error) throw new Error(error.message);
  const staff: StaffMember[] = (data ?? []).map((p) => ({
    id: p.id,
    name: p.full_name || p.email,
    email: p.email,
    role: isRole(p.role) ? p.role : "viewer",
    active: p.active,
    createdAt: p.created_at,
  }));
  return <TeamView staff={staff} />;
}

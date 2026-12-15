import type { Metadata } from "next";
import { Suspense } from "react";

import { TableSkeleton } from "@/components/table-skeleton";
import { ActivityView } from "@/features/activity/components/activity-view";
import { aiUsage30d, listActivity } from "@/features/activity/queries";
import { can } from "@/features/auth/permissions";
import { requireUser } from "@/features/auth/session";

export const metadata: Metadata = { title: "Activity" };

export default function ActivityPage({ searchParams }: PageProps<"/activity">) {
  return (
    <Suspense fallback={<TableSkeleton label="Loading activity" />}>
      <ActivityData searchParams={searchParams} />
    </Suspense>
  );
}

async function ActivityData({ searchParams }: Pick<PageProps<"/activity">, "searchParams">) {
  const user = await requireUser();
  const sp = await searchParams;
  const raw = Array.isArray(sp.via) ? sp.via[0] : sp.via;
  const via = raw === "human" || raw === "ai" || raw === "import" ? raw : "all";
  const [entries, usage] = await Promise.all([
    listActivity({ via: via === "all" ? undefined : via }),
    can(user, "admin") ? aiUsage30d() : Promise.resolve(null),
  ]);
  return <ActivityView key={via} entries={entries} via={via} usage={usage} />;
}

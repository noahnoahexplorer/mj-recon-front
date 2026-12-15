import type { Metadata } from "next";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/misc";
import { AppointmentsView } from "@/features/appointments/components/appointments-view";
import { listAppointments } from "@/features/appointments/queries";
import { requireUser } from "@/features/auth/session";
import { addDays, diffDays, isIsoDate, startOfWeek, todayIso } from "@/lib/dates";

export const metadata: Metadata = { title: "Appointments" };

export default function AppointmentsPage({ searchParams }: PageProps<"/appointments">) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <AppointmentsData searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function AppointmentsData({ searchParams }: Pick<PageProps<"/appointments">, "searchParams">) {
  await requireUser();
  const sp = await searchParams;
  const today = todayIso();
  let from = one(sp.from);
  let to = one(sp.to);
  if (!isIsoDate(from) || !isIsoDate(to) || from > to) {
    from = startOfWeek(today);
    to = addDays(from, 6);
  }
  // A year at most per view; the Excel export covers the same range.
  if (diffDays(to, from) > 366) to = addDays(from, 366);
  const appointments = await listAppointments(from, to);
  return <AppointmentsView key={`${from}:${to}`} from={from} to={to} appointments={appointments} />;
}

function ListSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-busy="true" aria-label="Loading appointments">
      <div className="flex flex-col gap-3 px-4 pb-3 pt-4 sm:px-6 sm:pt-5">
        <div className="flex items-center gap-3">
          <Skeleton className="h-7 w-44" />
          <Skeleton className="ml-auto h-8.5 w-56 rounded-md" />
        </div>
        <Skeleton className="h-8.5 w-[520px] max-w-full rounded-md" />
      </div>
      <div className="border-t border-line">
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className="flex items-center gap-4 border-b border-line/70 px-6 py-3">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-44" />
            <Skeleton className="h-5 w-40 rounded-full" />
            <Skeleton className="h-4 flex-1" />
          </div>
        ))}
      </div>
    </div>
  );
}

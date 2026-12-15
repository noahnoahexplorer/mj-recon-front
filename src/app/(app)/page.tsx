import type { Metadata } from "next";
import { Suspense } from "react";

import { Orb } from "@/components/ui/misc";
import { listAppointments } from "@/features/appointments/queries";
import { isInactive } from "@/features/appointments/status";
import { requireUser } from "@/features/auth/session";
import { HomeDesktop } from "@/features/home/components/home-desktop";
import { MobileChat } from "@/features/home/components/mobile-chat";
import { PulseCard, PulseLine, PulseSkeleton } from "@/features/home/components/pulse";
import { getViewMode } from "@/features/view/mode";
import { todayIso } from "@/lib/dates";
import { plural } from "@/lib/utils";

export const metadata: Metadata = { title: "Home" };

/** Home is MJ AI: the whole desktop page, and the first tab on a phone. */
export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center" aria-busy="true" aria-label="Loading">
          <Orb size={44} thinking />
        </div>
      }
    >
      <Home />
    </Suspense>
  );
}

async function Home() {
  await requireUser();
  const today = todayIso();
  const [mode, appointments] = await Promise.all([getViewMode(), listAppointments(today, today)]);
  const coming = appointments.filter((a) => !isInactive(a.status)).length;

  // Where things stand, in one line under the greeting. The recon part streams in when it is ready.
  const brief = (
    <>
      {coming === 0 ? (
        "Nothing is booked for today yet."
      ) : (
        <>
          <strong className="font-semibold text-ink">{plural(coming, "appointment")}</strong> today.
        </>
      )}{" "}
      <Suspense fallback={null}>
        <PulseLine />
      </Suspense>
    </>
  );

  if (mode === "mobile") return <MobileChat brief={brief} />;
  return (
    <HomeDesktop
      appointments={appointments}
      brief={brief}
      pulse={
        <Suspense fallback={<PulseSkeleton />}>
          <PulseCard />
        </Suspense>
      }
    />
  );
}

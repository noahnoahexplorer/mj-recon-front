import { Suspense, type ReactNode } from "react";

import { DesktopShell } from "@/components/shell/desktop-shell";
import { MobileShell } from "@/components/shell/mobile-shell";
import { Orb } from "@/components/ui/misc";
import { AgentProvider } from "@/features/agent/context";
import { requireUser } from "@/features/auth/session";
import { ImportProvider } from "@/features/imports/import-context";
import { AppProvider } from "@/features/reference/context";
import { listDoctors, listTreatments } from "@/features/reference/queries";
import { getRoomRules, listRooms } from "@/features/rooms/queries";
import { ViewProvider } from "@/features/view/context";
import { getViewState } from "@/features/view/mode";
import { clinicHour, todayIso } from "@/lib/dates";
import { APP_NAME } from "@/lib/env";

/**
 * Everything behind sign-in. The session and the view mode are read at request time, so the whole
 * shell streams in behind one boundary; what ships instantly is the orb below.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}

async function Shell({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const [doctors, treatments, rooms, roomRules, view] = await Promise.all([
    listDoctors(),
    listTreatments(),
    listRooms(),
    getRoomRules(),
    getViewState(),
  ]);
  const now = new Date();

  return (
    <AppProvider
      user={user}
      today={todayIso(now)}
      hour={clinicHour(now)}
      doctors={doctors}
      treatments={treatments}
      rooms={rooms}
      roomRules={roomRules}
    >
      <ViewProvider mode={view.mode} explicit={view.explicit}>
        <ImportProvider>
          {/* The conversation with MJ AI lives above both shells, so switching mode keeps it. */}
          <AgentProvider>
            {view.mode === "mobile" ? <MobileShell>{children}</MobileShell> : <DesktopShell>{children}</DesktopShell>}
          </AgentProvider>
        </ImportProvider>
      </ViewProvider>
    </AppProvider>
  );
}

/** Shown before the mode is known, so it suits both: the orb, breathing. */
function ShellSkeleton() {
  return (
    <div className="flex h-dvh flex-col items-center justify-center gap-4" aria-busy="true" aria-label="Loading">
      <Orb size={48} thinking />
      <span className="text-[13px] font-medium tracking-[-0.01em] text-ink-3">{APP_NAME}</span>
    </div>
  );
}

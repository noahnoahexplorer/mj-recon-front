"use client";

import { SquarePen } from "lucide-react";
import type { ReactNode } from "react";

import { RealtimeRefresh } from "@/components/realtime-refresh";
import { Button } from "@/components/ui/button";
import { AgentPanel } from "@/features/agent/components/agent-panel";
import { useAgent } from "@/features/agent/context";
import type { Appointment } from "@/features/appointments/types";
import { useApp } from "@/features/reference/context";
import { formatDayFull } from "@/lib/dates";
import { TodayCard } from "./today-card";

/**
 * The desktop home: MJ AI in the middle of the canvas, with today's bookings and the state of the
 * reconciliation beside it. Say what you need; watch it land on the right.
 */
export function HomeDesktop({
  appointments,
  brief,
  pulse,
}: {
  appointments: Appointment[];
  /** The line under the greeting. */
  brief: ReactNode;
  /** The reconciliation card (streams in on its own). */
  pulse: ReactNode;
}) {
  const agent = useAgent();
  const { today } = useApp();

  return (
    <div className="flex min-h-0 flex-1">
      <RealtimeRefresh />
      <section className="flex min-w-0 flex-1 flex-col" aria-label="MJ AI">
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 px-6">
          <p className="text-[13px] font-medium text-ink-3">{formatDayFull(today)}</p>
          {agent.messages.length ? (
            <Button variant="ghost" size="sm" onClick={agent.reset}>
              <SquarePen />
              New chat
            </Button>
          ) : null}
        </header>
        <AgentPanel variant="page" brief={brief} />
      </section>

      <aside className="hidden w-[376px] shrink-0 flex-col gap-3 py-3 pr-3 min-[1160px]:flex" aria-label="At a glance">
        <TodayCard appointments={appointments} />
        {pulse}
      </aside>
    </div>
  );
}

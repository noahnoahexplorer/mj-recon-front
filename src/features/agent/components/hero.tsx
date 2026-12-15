"use client";

import { CalendarDays, CalendarPlus, FileSearch, UserX, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Orb } from "@/components/ui/misc";
import { can } from "@/features/auth/permissions";
import { useApp } from "@/features/reference/context";
import { cn } from "@/lib/utils";
import { useAgent } from "../context";
import type { AgentVariant } from "./thread";

type Starter = { icon: LucideIcon; title: string; hint: string; run: () => void };

/** Four things MJ AI can do right now. Each is one tap to a real result, not a tutorial. */
function useStarters(): Starter[] {
  const agent = useAgent();
  const { user } = useApp();
  return [
    ...(can(user, "key")
      ? [
          {
            icon: CalendarPlus,
            title: "Book appointments",
            hint: "Paste the list or type it",
            run: () =>
              agent.summon({
                text: "Tomorrow, Dr Tong\nAlice Tan 9.15am cholesterol drip VIP 3\nBob Lim 2.30pm AO double gluta VIP 4",
                select: true,
              }),
          },
        ]
      : []),
    {
      icon: CalendarDays,
      title: "Today's schedule",
      hint: "Who is coming in",
      run: () => agent.send("What's on the schedule today?"),
    },
    {
      icon: FileSearch,
      title: "Treatments with no DO",
      hint: "From the latest DO listing",
      run: () => agent.send("Which treatments have no DO in the latest DO listing?"),
    },
    ...(can(user, "status")
      ? [
          {
            icon: UserX,
            title: "No-show or cancel",
            hint: "Update a booking in words",
            run: () => agent.summon({ text: "Alice Tan no show today", select: true }),
          },
        ]
      : []),
  ];
}

/** Who MJ AI is talking to and where things stand: the orb, the greeting, one line of facts. */
export function AgentIntro({ size, brief }: { size: "lg" | "md"; brief?: ReactNode }) {
  const { user, hour } = useApp();
  const firstName = user.name.trim().split(/\s+/)[0] || "there";
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const lg = size === "lg";
  return (
    <div className="animate-rise-in">
      <Orb size={lg ? 60 : 50} />
      <h1 className={cn("title mt-6 text-ink", lg ? "text-[54px]" : "text-[38px]")}>
        {greeting}, <span className="italic">{firstName}.</span>
      </h1>
      <div className={cn("mt-3 leading-relaxed text-ink-2", lg ? "text-[16px]" : "text-[15px]")}>
        {brief ?? "Book, change or ask anything about the clinic's appointments."}
      </div>
    </div>
  );
}

export function AgentStarters({ columns }: { columns: 2 | 4 }) {
  const agent = useAgent();
  const starters = useStarters();
  return (
    <div className={cn("grid gap-2.5", columns === 4 ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-2")}>
      {starters.map((s, i) => (
        <button
          key={s.title}
          type="button"
          onClick={s.run}
          disabled={agent.busy}
          style={{ animationDelay: `${140 + i * 55}ms` }}
          className="glass group flex animate-rise-in flex-col items-start gap-3 rounded-2xl p-3.5 text-left transition-[transform,box-shadow] duration-300 hover:-translate-y-0.5 hover:shadow-lg active:scale-[0.98]"
        >
          <span className="flex size-9 items-center justify-center rounded-xl bg-ink/[0.05] text-ink-2 transition-colors duration-300 group-hover:bg-ink group-hover:text-white">
            <s.icon className="size-[18px]" />
          </span>
          <span>
            <span className="block text-[14px] font-semibold tracking-[-0.01em] text-ink">{s.title}</span>
            <span className="mt-0.5 block text-[12.5px] leading-snug text-ink-3">{s.hint}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

/**
 * What the thread shows before the first message. On the phone: the greeting with the starters
 * under it (the composer stays at the thumb). In the dock: a compact version.
 */
export function AgentHero({ variant, brief }: { variant: AgentVariant; brief?: ReactNode }) {
  const agent = useAgent();
  const starters = useStarters();

  if (variant === "dock") {
    return (
      <div className="flex flex-1 flex-col justify-center gap-5 px-5 py-6">
        <div>
          <Orb size={40} />
          <p className="title mt-4 text-[27px] text-ink">How can I help?</p>
          <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-3">
            I can book, change and look things up while you stay on this page.
          </p>
        </div>
        <div className="-mx-1.5 flex flex-col gap-0.5">
          {starters.map((s) => (
            <button
              key={s.title}
              type="button"
              onClick={s.run}
              disabled={agent.busy}
              className="flex items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-ink/[0.045]"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-ink/[0.05] text-ink-2">
                <s.icon className="size-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-[13.5px] font-medium text-ink">{s.title}</span>
                <span className="block truncate text-[12px] text-ink-3">{s.hint}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-1 flex-col justify-center gap-7 px-5 py-6">
      <AgentIntro size="md" brief={brief} />
      <AgentStarters columns={2} />
    </div>
  );
}

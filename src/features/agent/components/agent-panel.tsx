"use client";

import type { ReactNode } from "react";

import { useAgent } from "../context";
import { Composer } from "./composer";
import { AgentHero, AgentIntro, AgentStarters } from "./hero";
import { Thread, type AgentVariant } from "./thread";

/**
 * MJ AI as a surface: the conversation with the composer under it. The same panel is the desktop
 * home ("page"), the panel docked beside any page ("dock") and the phone's chat tab ("mobile").
 * `brief` is the line under the greeting (where things stand today).
 *
 * On the desktop home, before the first message, everything gathers in the middle of the page:
 * greeting, composer, starters. One thing to look at, one place to type.
 */
export function AgentPanel({ variant, brief }: { variant: AgentVariant; brief?: ReactNode }) {
  const { messages } = useAgent();

  if (variant === "page" && messages.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="m-auto flex w-full max-w-[820px] flex-col gap-7 px-5 pb-14 pt-6">
          <AgentIntro size="lg" brief={brief} />
          <Composer variant="page" flush autoFocus />
          <AgentStarters columns={4} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Thread variant={variant} hero={<AgentHero variant={variant} brief={brief} />} />
      <Composer variant={variant} autoFocus={variant === "page"} />
    </div>
  );
}

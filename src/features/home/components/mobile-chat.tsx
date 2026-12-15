"use client";

import { SquarePen } from "lucide-react";
import type { ReactNode } from "react";

import { Orb } from "@/components/ui/misc";
import { AgentPanel } from "@/features/agent/components/agent-panel";
import { useAgent } from "@/features/agent/context";

/** The phone's home screen: the conversation with MJ AI, nothing else. */
export function MobileChat({ brief }: { brief: ReactNode }) {
  const agent = useAgent();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {agent.messages.length ? (
        <header className="flex h-12 shrink-0 items-center gap-2.5 px-4">
          <Orb size={26} thinking={agent.busy} />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="text-[15px] font-semibold tracking-[-0.02em] text-ink">MJ AI</p>
            <p className="text-[11.5px] text-ink-3">{agent.busy ? "Working…" : "Powered by Claude"}</p>
          </div>
          <button
            type="button"
            onClick={agent.reset}
            aria-label="New chat"
            className="glass inline-flex size-9 items-center justify-center rounded-full text-ink-2 active:scale-95"
          >
            <SquarePen className="size-4" />
          </button>
        </header>
      ) : null}
      <AgentPanel variant="mobile" brief={brief} />
    </div>
  );
}

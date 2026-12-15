"use client";

import { PanelRightClose, SquarePen } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { usePathname } from "next/navigation";

import { Tooltip } from "@/components/ui/menu";
import { Orb } from "@/components/ui/misc";
import { useAgent } from "../context";
import { AgentPanel } from "./agent-panel";

const WIDTH = 420;

function HeaderButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip label={label} side="bottom">
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className="inline-flex size-8 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-ink/[0.06] hover:text-ink"
      >
        {children}
      </button>
    </Tooltip>
  );
}

/**
 * Desktop: MJ AI beside whatever you are looking at. It slides in next to the page (the page
 * makes room; nothing is covered), so you can talk to it while watching the board or the recon
 * change. On the home screen the agent is the page itself, so the dock stays away.
 */
export function AgentDock() {
  const agent = useAgent();
  const pathname = usePathname();
  const show = agent.dockOpen && pathname !== "/";

  return (
    <AnimatePresence initial={false}>
      {show ? (
        <motion.aside
          key="agent-dock"
          aria-label="MJ AI"
          initial={{ width: 0, opacity: 0 }}
          animate={{ width: WIDTH + 8, opacity: 1 }}
          exit={{ width: 0, opacity: 0 }}
          transition={{ type: "spring", stiffness: 360, damping: 38 }}
          className="shrink-0 overflow-hidden"
        >
          <div
            className="glass my-2 mr-2 flex h-[calc(100%-16px)] flex-col overflow-hidden rounded-[22px]"
            style={{ width: WIDTH }}
          >
            <header className="flex shrink-0 items-center gap-2.5 px-3.5 pb-2 pt-3">
              <Orb size={24} thinking={agent.busy} />
              <div className="min-w-0 flex-1 leading-tight">
                <p className="text-[14px] font-semibold tracking-[-0.015em] text-ink">MJ AI</p>
                <p className="text-[11.5px] text-ink-3">{agent.busy ? "Working…" : "Ready"}</p>
              </div>
              {agent.messages.length ? (
                <HeaderButton label="New chat" onClick={agent.reset}>
                  <SquarePen className="size-4" />
                </HeaderButton>
              ) : null}
              <HeaderButton label="Close (Ctrl K)" onClick={() => agent.setDockOpen(false)}>
                <PanelRightClose className="size-4" />
              </HeaderButton>
            </header>
            <AgentPanel variant="dock" />
          </div>
        </motion.aside>
      ) : null}
    </AnimatePresence>
  );
}

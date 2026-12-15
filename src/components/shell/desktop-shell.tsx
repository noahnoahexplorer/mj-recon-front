"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { AgentDock } from "@/features/agent/components/dock";
import { cn } from "@/lib/utils";
import { ShellOverlays } from "./overlays";
import { Sidebar } from "./sidebar";

/**
 * The desktop workspace: navigation on the canvas, the page on a floating sheet, and MJ AI
 * docking in beside it. The home screen has no sheet: there the agent itself is the page, set
 * straight on the canvas.
 */
export function DesktopShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const bare = pathname === "/";
  return (
    <ShellOverlays>
      <div data-view="desktop" className="flex h-dvh overflow-hidden">
        <Sidebar />
        <main
          className={cn(
            "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden",
            !bare &&
              "my-2 mr-2 rounded-[22px] bg-surface shadow-[0_0_0_1px_oklch(0.25_0.04_280/0.07),0_10px_30px_-12px_oklch(0.3_0.1_285/0.18)]",
          )}
        >
          {children}
        </main>
        <AgentDock />
      </div>
    </ShellOverlays>
  );
}

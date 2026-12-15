"use client";

import { CalendarDays, ChevronLeft, LayoutGrid, Scale, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { Orb } from "@/components/ui/misc";
import { useAgent } from "@/features/agent/context";
import { DeviceFrame } from "@/features/view/components/device-frame";
import { cn } from "@/lib/utils";
import { isActivePath } from "./nav";
import { ShellOverlays } from "./overlays";

/** `icon: null` is MJ AI: its tab shows the orb. */
const TABS: { href: string; label: string; icon: LucideIcon | null }[] = [
  { href: "/", label: "MJ AI", icon: null },
  { href: "/schedule", label: "Schedule", icon: CalendarDays },
  { href: "/recon", label: "Recon", icon: Scale },
  { href: "/more", label: "More", icon: LayoutGrid },
];

function TabBar() {
  const pathname = usePathname();
  const agent = useAgent();
  // Pages without a tab of their own (Catalog, Team ...) are reached from More.
  const current = TABS.find((t) => isActivePath(pathname, t.href))?.href ?? "/more";

  return (
    <nav
      aria-label="Main"
      // While typing to MJ AI on a touch keyboard the bar steps aside, so the chat keeps the room.
      className="shrink-0 px-5 pb-[calc(var(--safe-bottom)+8px)] pt-1 [@media(pointer:coarse)]:group-has-[[data-agent-input]:focus]/shell:hidden"
    >
      <div className="glass flex h-[60px] items-stretch gap-1 rounded-full p-1.5">
        {TABS.map((tab) => {
          const active = tab.href === current;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex flex-1 flex-col items-center justify-center gap-[3px] rounded-full text-[10.5px] font-medium transition-colors duration-200",
                active ? "text-ink" : "text-ink-3",
              )}
            >
              {active ? (
                <motion.span
                  layoutId="tab-active"
                  className="absolute inset-0 rounded-full bg-ink/[0.075]"
                  transition={{ type: "spring", stiffness: 520, damping: 40 }}
                />
              ) : null}
              <span className="relative flex h-[22px] items-center">
                {tab.icon ? (
                  <tab.icon className="size-[21px]" strokeWidth={active ? 2.2 : 1.8} />
                ) : (
                  <Orb size={21} thinking={agent.busy} />
                )}
              </span>
              <span className="relative leading-none">{tab.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

/**
 * The phone experience: MJ AI first, then the day and the recon, one thumb away. Tab screens fill
 * the display; the other pages open on a sheet with a way back.
 */
export function MobileShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const secondary = !TABS.some((t) => t.href === pathname);

  return (
    <DeviceFrame>
      <ShellOverlays>
        <div className="group/shell flex h-full flex-col pt-(--safe-top)">
          {secondary ? (
            <div className="flex h-10 shrink-0 items-center px-2">
              <Link
                href="/more"
                className="inline-flex h-9 items-center gap-0.5 rounded-full pl-1 pr-3 text-[15px] font-medium text-accent-ink active:bg-ink/[0.05]"
              >
                <ChevronLeft className="size-5" />
                More
              </Link>
            </div>
          ) : null}
          <div
            className={cn(
              "relative flex min-h-0 flex-1 flex-col",
              secondary &&
                "mx-2 mb-1 overflow-hidden rounded-[24px] bg-surface shadow-[0_0_0_1px_oklch(0.25_0.04_280/0.07),var(--shadow-md)]",
            )}
          >
            {children}
          </div>
          <TabBar />
        </div>
      </ShellOverlays>
    </DeviceFrame>
  );
}

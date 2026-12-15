"use client";

import { Monitor } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { PortalContainer } from "@/components/ui/portal";
import { useView } from "../context";

/**
 * The mobile app's screen. On a phone it is the whole display. On a computer (mobile mode picked
 * with the toggle) it is drawn as a phone, with the island and the home bar, and everything the
 * app pops up (sheets, menus, dialogs) is mounted inside the phone's screen, so what you see is
 * what staff get on their own phones.
 */
export function DeviceFrame({ children }: { children: ReactNode }) {
  const { setMode, switching } = useView();
  const [screen, setScreen] = useState<HTMLDivElement | null>(null);

  return (
    <div className="flex h-dvh items-center justify-center gap-14 overflow-hidden min-[700px]:px-8">
      {/* Beside the phone on a wide screen: what this is, and the way back. */}
      <aside className="hidden w-[310px] shrink-0 flex-col items-start min-[1100px]:flex">
        <Brand />
        <h1 className="title mt-9 text-[44px] text-ink">
          The clinic, <span className="italic">in a chat.</span>
        </h1>
        <p className="mt-4 text-[15px] leading-relaxed text-ink-2">
          This is mobile mode: what staff see on their phone. Tell MJ AI what to book or change, check the day, and
          clear the reconciliation, all from one thread.
        </p>
        <Button variant="primary" size="lg" className="mt-7" onClick={() => setMode("desktop")} disabled={switching}>
          <Monitor />
          Back to desktop view
        </Button>
        <p className="mt-3 text-[12.5px] leading-relaxed text-ink-3">
          A phone opens in this mode on its own. The choice is remembered on each device.
        </p>
      </aside>

      {/* The phone body appears from 700px up; below that the screen is simply the display. */}
      <div
        className={
          "relative h-full w-full min-[700px]:h-[min(884px,calc(100dvh-36px))] min-[700px]:w-[412px] min-[700px]:shrink-0 " +
          "min-[700px]:rounded-[58px] min-[700px]:bg-[linear-gradient(150deg,oklch(0.36_0.02_280),oklch(0.12_0.02_280)_70%)] min-[700px]:p-[11px] " +
          "min-[700px]:shadow-[0_0_0_1px_oklch(0.5_0.02_280),inset_0_0_0_1.5px_oklch(0.55_0.02_280/0.6),0_60px_120px_-40px_oklch(0.3_0.16_287/0.6),0_30px_60px_-30px_oklch(0.2_0.05_280/0.55)]"
        }
      >
        <div
          ref={setScreen}
          data-view="mobile"
          className={
            "aurora relative h-full w-full overflow-hidden " +
            "min-[700px]:rounded-[47px] min-[700px]:[transform:translateZ(0)] min-[700px]:[--safe-bottom:20px] min-[700px]:[--safe-top:48px]"
          }
        >
          <PortalContainer container={screen}>{children}</PortalContainer>
          <span
            aria-hidden
            className="pointer-events-none absolute left-1/2 top-[11px] z-[200] hidden h-[31px] w-[108px] -translate-x-1/2 rounded-full bg-black min-[700px]:block"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute bottom-[7px] left-1/2 z-[200] hidden h-[5px] w-[134px] -translate-x-1/2 rounded-full bg-ink/80 min-[700px]:block"
          />
        </div>
      </div>

      {/* Mid-width windows have no room for the side note: keep the way back within reach. */}
      <Button
        variant="secondary"
        size="sm"
        className="fixed right-4 top-4 hidden min-[700px]:max-[1099px]:inline-flex"
        onClick={() => setMode("desktop")}
        disabled={switching}
      >
        <Monitor />
        Desktop view
      </Button>
    </div>
  );
}

"use client";

import { createContext, use, type ReactNode } from "react";

/**
 * Where dialogs, sheets, menus and popovers are mounted. By default that is the page body. The
 * phone preview on a computer points it at the phone's screen, so everything that pops up stays
 * inside the phone exactly as it would on a real device.
 */
const PortalContext = createContext<HTMLElement | null>(null);

export function PortalContainer({ container, children }: { container: HTMLElement | null; children: ReactNode }) {
  return <PortalContext value={container}>{children}</PortalContext>;
}

export function usePortalContainer(): HTMLElement | undefined {
  return use(PortalContext) ?? undefined;
}

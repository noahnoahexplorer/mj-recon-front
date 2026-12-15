"use client";

import { useRouter } from "next/navigation";
import { createContext, use, useCallback, useEffect, useMemo, useTransition, type ReactNode } from "react";

import { NARROW_QUERY, VIEW_AUTO_COOKIE, VIEW_COOKIE, type ViewMode } from "./constants";

type ViewApi = {
  mode: ViewMode;
  explicit: boolean;
  /** Switch experience. The choice is remembered on this device. */
  setMode: (mode: ViewMode) => void;
  /** The switch is on its way (the new shell is streaming in). */
  switching: boolean;
};

const ViewContext = createContext<ViewApi | null>(null);

const YEAR = 60 * 60 * 24 * 365;

export function ViewProvider({ mode, explicit, children }: { mode: ViewMode; explicit: boolean; children: ReactNode }) {
  const router = useRouter();
  const [switching, startSwitch] = useTransition();

  const setMode = useCallback(
    (next: ViewMode) => {
      document.cookie = `${VIEW_COOKIE}=${next}; path=/; max-age=${YEAR}; samesite=lax`;
      startSwitch(() => router.refresh());
    },
    [router],
  );

  // Nothing picked: a narrow window on a computer gets the mobile experience, and gets the
  // desktop one back when it is widened. The server cannot see the window, so the browser tells it.
  useEffect(() => {
    if (explicit) return;
    const query = window.matchMedia(NARROW_QUERY);
    const sync = () => {
      const wanted: ViewMode = query.matches ? "mobile" : "desktop";
      if (wanted === mode) return;
      document.cookie = `${VIEW_AUTO_COOKIE}=${wanted}; path=/; samesite=lax`;
      router.refresh();
    };
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, [explicit, mode, router]);

  // Dialogs and menus mount on <body>, outside the shell: tell them the mode too.
  useEffect(() => {
    document.body.dataset.view = mode;
    return () => {
      delete document.body.dataset.view;
    };
  }, [mode]);

  // "Desktop view" picked on a phone: lay the page out at desktop width and let the browser zoom
  // out, the way "request desktop site" does.
  useEffect(() => {
    const meta = document.querySelector('meta[name="viewport"]');
    if (!meta) return;
    const phone = Math.min(window.screen.width, window.screen.height) < 700;
    meta.setAttribute(
      "content",
      mode === "desktop" && explicit && phone
        ? "width=1280"
        : "width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content",
    );
  }, [mode, explicit]);

  const value = useMemo(() => ({ mode, explicit, setMode, switching }), [mode, explicit, setMode, switching]);
  return <ViewContext value={value}>{children}</ViewContext>;
}

export function useView(): ViewApi {
  const ctx = use(ViewContext);
  if (!ctx) throw new Error("useView must be used inside <ViewProvider>");
  return ctx;
}

/** The current mode, or "desktop" outside the app shell (sign-in pages). */
export function useViewMode(): ViewMode {
  return use(ViewContext)?.mode ?? "desktop";
}

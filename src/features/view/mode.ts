import "server-only";

import { cookies, headers } from "next/headers";
import { cache } from "react";

import { isViewMode, VIEW_AUTO_COOKIE, VIEW_COOKIE, type ViewMode } from "./constants";

export type ViewState = {
  mode: ViewMode;
  /** True when the person picked the mode with the toggle (so the window size no longer decides). */
  explicit: boolean;
};

/**
 * Which experience to render for this request: the picked mode, else what the browser measured
 * for a narrow window, else a guess from the device. Request-time, so call it inside <Suspense>.
 */
export const getViewState = cache(async (): Promise<ViewState> => {
  const jar = await cookies();
  const picked = jar.get(VIEW_COOKIE)?.value;
  if (isViewMode(picked)) return { mode: picked, explicit: true };
  const measured = jar.get(VIEW_AUTO_COOKIE)?.value;
  if (isViewMode(measured)) return { mode: measured, explicit: false };
  const agent = (await headers()).get("user-agent") ?? "";
  return { mode: /Mobi|Android|iPhone|iPod/i.test(agent) ? "mobile" : "desktop", explicit: false };
});

export async function getViewMode(): Promise<ViewMode> {
  return (await getViewState()).mode;
}

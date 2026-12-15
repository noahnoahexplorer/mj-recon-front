"use client";

import { useSyncExternalStore } from "react";

import { formatAgo, formatStamp } from "@/lib/dates";

function subscribe(onTick: () => void) {
  const timer = setInterval(onTick, 30_000);
  return () => clearInterval(timer);
}

/**
 * "5 min ago", kept current. The server (and the first client render) shows the absolute
 * clinic-local time, so the HTML is identical on both sides; the relative label takes over
 * once the page is live.
 */
export function TimeAgo({ ts }: { ts: string }) {
  const label = useSyncExternalStore(
    subscribe,
    () => formatAgo(ts),
    () => formatStamp(ts),
  );
  return (
    <time dateTime={ts} title={formatStamp(ts)}>
      {label}
    </time>
  );
}

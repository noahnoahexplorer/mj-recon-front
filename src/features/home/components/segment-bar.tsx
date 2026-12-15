"use client";

import { Tooltip } from "@/components/ui/menu";
import { cn } from "@/lib/utils";

export type Segment = { label: string; value: number; tone: "danger" | "neutral" | "ok" };

const FILL: Record<Segment["tone"], string> = {
  danger: "bg-danger",
  neutral: "bg-ink/22",
  ok: "bg-ok",
};

/** The same colours as small squares, for the rows that name each part. */
export function Swatch({ tone }: { tone: Segment["tone"] }) {
  return <span aria-hidden className={cn("inline-block size-2.5 shrink-0 rounded-[3px]", FILL[tone])} />;
}

/**
 * One whole split into its parts, as a thin bar. It carries no text: the rows beside it name each
 * part and give its number, and hovering or tabbing to a part says the same. Red and green never
 * sit next to each other (the neutral part goes between), so the split still reads without colour
 * vision.
 */
export function SegmentBar({ parts, className }: { parts: Segment[]; className?: string }) {
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  if (total === 0) return null;
  return (
    <div
      role="img"
      aria-label={parts.map((p) => `${p.label} ${p.value}`).join(", ")}
      className={cn("flex h-2 w-full gap-[2px]", className)}
    >
      {parts
        .filter((p) => p.value > 0)
        .map((p) => (
          <Tooltip key={p.label} label={`${p.label}: ${p.value} of ${total} (${Math.round((p.value / total) * 100)}%)`}>
            <span
              tabIndex={0}
              className={cn("h-full min-w-1.5 rounded-full outline-offset-2", FILL[p.tone])}
              style={{ flexGrow: p.value, flexBasis: 0 }}
            />
          </Tooltip>
        ))}
    </div>
  );
}

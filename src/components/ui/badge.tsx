import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

const tones = {
  neutral: "border-transparent bg-ink/[0.055] text-ink-2",
  outline: "border-line bg-surface text-ink-2",
  ok: "border-ok-line/70 bg-ok-soft text-ok-ink",
  warn: "border-warn-line/70 bg-warn-soft text-warn-ink",
  danger: "border-danger-line/70 bg-danger-soft text-danger-ink",
  info: "border-info-line/70 bg-info-soft text-info-ink",
  accent: "border-accent-line/70 bg-accent-soft text-accent-ink",
  hue: "border-(--hue-line)/70 bg-(--hue-soft) text-(--hue-ink)",
  ink: "border-transparent bg-ink text-white",
} as const;

export type BadgeTone = keyof typeof tones;

export function Badge({
  tone = "neutral",
  className,
  ...props
}: ComponentProps<"span"> & { tone?: BadgeTone }) {
  return (
    <span
      className={cn(
        "inline-flex h-[21px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-[7px] text-[11.5px] font-medium leading-none",
        "[&_svg]:size-3 [&_svg]:shrink-0",
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}

/** Small coloured dot, e.g. in front of a doctor name. Colour comes from the nearest data-hue. */
export function HueDot({ className, ...props }: ComponentProps<"span">) {
  return <span className={cn("inline-block size-2 shrink-0 rounded-full bg-(--hue)", className)} {...props} />;
}

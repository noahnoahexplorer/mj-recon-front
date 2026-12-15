"use client";

import { motion } from "motion/react";
import { useId, type ReactNode } from "react";

import { cn } from "@/lib/utils";

export type SegmentedOption<T extends string> = {
  value: T;
  label: ReactNode;
  count?: number;
  disabled?: boolean;
};

/**
 * Segmented control: a small set of mutually exclusive views or filters. The selection slides
 * between options. Rendered as a radio group so it is keyboard and screen-reader friendly.
 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = "md",
  className,
  label,
  stretch = false,
}: {
  value: T;
  onChange: (value: T) => void;
  options: SegmentedOption<T>[];
  size?: "sm" | "md";
  className?: string;
  label: string;
  /** Options share the full width equally (mobile headers). */
  stretch?: boolean;
}) {
  const id = useId();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("items-center gap-0.5 rounded-xl bg-ink/[0.055] p-1", stretch ? "flex w-full" : "inline-flex", className)}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={opt.disabled}
            onClick={() => onChange(opt.value)}
            className={cn(
              "relative inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition-colors duration-200",
              size === "sm" ? "h-7 px-2.5 text-[12px]" : "h-8 px-3 text-[13px] mobile:h-9.5",
              stretch && "min-w-0 flex-1 px-1.5",
              active ? "text-ink" : "text-ink-3 hover:text-ink",
              opt.disabled && "pointer-events-none opacity-45",
            )}
          >
            {active ? (
              <motion.span
                layoutId={`${id}-thumb`}
                className="absolute inset-0 rounded-lg bg-surface shadow-[0_0_0_1px_oklch(0.25_0.04_280/0.05),var(--shadow-sm)]"
                transition={{ type: "spring", stiffness: 520, damping: 42 }}
              />
            ) : null}
            <span className="relative z-10 inline-flex min-w-0 items-center gap-1.5">
              <span className="truncate">{opt.label}</span>
              {typeof opt.count === "number" ? (
                <span
                  className={cn(
                    "tnum rounded-full px-1.5 text-[11px] leading-[18px]",
                    active ? "bg-ink/[0.07] text-ink-2" : "bg-ink/[0.06] text-ink-3",
                  )}
                >
                  {opt.count}
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

import { Slot } from "radix-ui";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

const base =
  "inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium " +
  "transition-[background-color,border-color,color,box-shadow,transform,opacity,filter] duration-200 ease-out " +
  "active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 " +
  "[&_svg]:pointer-events-none [&_svg]:shrink-0";

const variants = {
  /** The decision: one per view. */
  primary:
    "bg-ink text-white shadow-[inset_0_1px_0_oklch(1_0_0/0.14),0_1px_2px_oklch(0.2_0.03_280/0.35),0_6px_14px_-6px_oklch(0.2_0.03_280/0.5)] hover:bg-ink/88",
  secondary:
    "bg-surface text-ink shadow-[0_0_0_1px_var(--color-line),var(--shadow-xs)] hover:bg-subtle hover:shadow-[0_0_0_1px_var(--color-line-strong),var(--shadow-sm)]",
  ghost: "text-ink-2 hover:bg-ink/[0.055] hover:text-ink",
  subtle: "bg-ink/[0.055] text-ink hover:bg-ink/[0.09]",
  danger: "bg-danger text-white shadow-sm hover:bg-danger/90",
  "danger-ghost": "text-danger-ink hover:bg-danger-soft",
  /** Anything MJ AI does on your behalf. */
  ai:
    "bg-ai text-white shadow-[inset_0_1px_0_oklch(1_0_0/0.28),0_8px_22px_-8px_oklch(0.6_0.24_292/0.75)] " +
    "hover:brightness-110 hover:[background-position:60%_50%] [transition-property:background-position,filter,transform,box-shadow] duration-500",
  link: "text-accent-ink underline-offset-4 hover:underline",
} as const;

const sizes = {
  xs: "h-6.5 rounded-md px-2 text-[12px] [&_svg]:size-3.5",
  sm: "h-8 px-2.5 text-[12.5px] mobile:h-9 mobile:px-3 mobile:text-[13px] [&_svg]:size-3.5",
  md: "h-9.5 px-3.5 text-[13.5px] mobile:h-11 mobile:px-4 mobile:text-[14.5px] [&_svg]:size-4",
  lg: "h-11.5 rounded-xl px-5 text-[14.5px] mobile:h-12.5 mobile:text-[15.5px] [&_svg]:size-[18px]",
  "icon-sm": "size-8 mobile:size-9 [&_svg]:size-4",
  icon: "size-9.5 mobile:size-11 [&_svg]:size-[18px]",
  "icon-lg": "size-11.5 rounded-xl [&_svg]:size-5",
} as const;

export type ButtonProps = ComponentProps<"button"> & {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  /** Render the child element (e.g. a Link) with button styling. */
  asChild?: boolean;
};

export function Button({
  className,
  variant = "secondary",
  size = "md",
  asChild = false,
  type,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      className={cn(base, variants[variant], sizes[size], className)}
      {...(asChild ? {} : { type: type ?? "button" })}
      {...props}
    />
  );
}

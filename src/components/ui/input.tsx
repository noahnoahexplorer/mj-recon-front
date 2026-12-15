import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

/** In mobile mode fields are taller and use 16px text, which also stops iOS from zooming in on focus. */
export const fieldBase =
  "w-full rounded-lg border border-line bg-surface text-[13.5px] text-ink shadow-xs outline-none mobile:text-[16px] " +
  "transition-[border-color,box-shadow] duration-200 placeholder:text-ink-3 " +
  "hover:border-line-strong focus:border-accent/55 focus:ring-4 focus:ring-accent/12 " +
  "disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-3 " +
  "aria-invalid:border-danger/60 aria-invalid:ring-4 aria-invalid:ring-danger/10";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(fieldBase, "h-9.5 px-3 mobile:h-11.5", className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(fieldBase, "min-h-20 resize-y px-3 py-2 leading-relaxed", className)} {...props} />;
}

export function Label({ className, ...props }: ComponentProps<"label">) {
  return <label className={cn("text-[12.5px] font-medium text-ink-2", className)} {...props} />;
}

/** Label + control + optional hint / error, stacked. */
export function Field({
  label,
  htmlFor,
  hint,
  error,
  className,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  error?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? (
        <p className="text-[12px] text-danger-ink">{error}</p>
      ) : hint ? (
        <p className="text-[12px] leading-snug text-ink-3">{hint}</p>
      ) : null}
    </div>
  );
}

import type { ComponentProps, CSSProperties, ReactNode } from "react";

import { cn } from "@/lib/utils";

export function Kbd({ className, ...props }: ComponentProps<"kbd">) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] bg-ink/[0.06] px-1 font-mono text-[10.5px] font-medium text-ink-3",
        className,
      )}
      {...props}
    />
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cn("size-4 animate-spin text-current", className)} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.5" opacity="0.2" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton h-4", className)} aria-hidden />;
}

/**
 * MJ AI's presence: a small sphere of moving aurora light. It is the brand mark, the agent's
 * avatar and the "working" indicator (`thinking` makes it spin faster and breathe).
 */
export function Orb({ size = 24, thinking = false, className }: { size?: number; thinking?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      data-state={thinking ? "thinking" : "idle"}
      className={cn("orb", className)}
      style={
        {
          width: size,
          height: size,
          "--orb-blur": `${Math.max(1.5, size * 0.15)}px`,
          "--orb-glow": `${Math.max(6, size * 0.55)}px`,
          "--orb-glow-y": `${Math.max(2, size * 0.18)}px`,
        } as CSSProperties
      }
    />
  );
}

/** The four-point spark that marks AI actions and AI-written records. `animated` makes the gradient flow. */
export function Spark({ className, animated = false }: { className?: string; animated?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn("bg-ai inline-block size-4 shrink-0", animated && "animate-ai-flow", className)}
      style={{
        WebkitMask:
          "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 2c.6 4.9 3.1 7.4 8 8v4c-4.9.6-7.4 3.1-8 8h0c-.6-4.9-3.1-7.4-8-8v-4c4.9-.6 7.4-3.1 8-8z'/%3E%3C/svg%3E\") center / contain no-repeat",
        mask: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 2c.6 4.9 3.1 7.4 8 8v4c-4.9.6-7.4 3.1-8 8h0c-.6-4.9-3.1-7.4-8-8v-4c4.9-.6 7.4-3.1 8-8z'/%3E%3C/svg%3E\") center / contain no-repeat",
      }}
    />
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-14 text-center", className)}>
      {icon ? (
        <div className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-ink/[0.045] text-ink-3 [&_svg]:size-[22px]">
          {icon}
        </div>
      ) : null}
      <p className="text-[15.5px] font-semibold tracking-[-0.015em] text-ink">{title}</p>
      {children ? <p className="mt-1.5 max-w-sm text-[13.5px] leading-relaxed text-ink-3">{children}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const text =
    parts.length === 0 ? "?" : parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0];
  return (
    <span
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold uppercase tracking-wide text-ink",
        "bg-[linear-gradient(140deg,oklch(0.9_0.07_292),oklch(0.92_0.06_222))] shadow-[inset_0_0_0_1px_oklch(1_0_0/0.7),var(--shadow-xs)]",
        className,
      )}
      aria-hidden
    >
      {text}
    </span>
  );
}

/** Page title row used at the top of every screen. */
export function PageHeader({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h1 className="title text-[30px] text-ink mobile:text-[28px]">{title}</h1>
        {description ? <p className="mt-1.5 text-[13.5px] text-ink-3">{description}</p> : null}
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  );
}

export function Card({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("rounded-2xl bg-surface shadow-[0_0_0_1px_var(--color-line),var(--shadow-sm)]", className)}
      {...props}
    />
  );
}

"use client";

import { Check, ChevronDown } from "lucide-react";
import { Select as SelectPrimitive } from "radix-ui";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import { usePortalContainer } from "./portal";

export type SelectOption = { value: string; label: ReactNode; hint?: ReactNode };

/**
 * Styled select. Radix forbids an empty-string item value, so "no value" is passed as `emptyLabel`
 * and represented internally by a sentinel.
 */
const NONE = "__none__";

export function Select({
  value,
  onChange,
  options,
  placeholder = "Select…",
  emptyLabel,
  className,
  size = "md",
  id,
  disabled,
  invalid,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  /** When set, adds an item that clears the value (returns ""). */
  emptyLabel?: string;
  className?: string;
  size?: "sm" | "md";
  id?: string;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const container = usePortalContainer();
  return (
    <SelectPrimitive.Root
      value={value === "" ? (emptyLabel ? NONE : undefined) : value}
      onValueChange={(v) => onChange(v === NONE ? "" : v)}
      disabled={disabled}
    >
      <SelectPrimitive.Trigger
        id={id}
        aria-invalid={invalid || undefined}
        className={cn(
          "inline-flex w-full items-center justify-between gap-2 rounded-lg border border-line bg-surface text-left text-[13.5px] text-ink shadow-xs outline-none mobile:text-[16px]",
          "transition-[border-color,box-shadow] duration-200 hover:border-line-strong focus:border-accent/55 focus:ring-4 focus:ring-accent/12",
          "data-[placeholder]:text-ink-3 disabled:cursor-not-allowed disabled:bg-subtle",
          "aria-invalid:border-danger/60 aria-invalid:ring-4 aria-invalid:ring-danger/10",
          size === "sm" ? "h-8 px-2.5" : "h-9.5 px-3 mobile:h-11.5",
          className,
        )}
      >
        <span className="min-w-0 truncate">
          <SelectPrimitive.Value placeholder={placeholder} />
        </span>
        <SelectPrimitive.Icon>
          <ChevronDown className="size-3.5 text-ink-3" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal container={container}>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={6}
          collisionBoundary={container ?? []}
          collisionPadding={8}
          className="popover z-[60] max-h-72 min-w-(--radix-select-trigger-width) overflow-hidden rounded-xl border border-line bg-surface/95 text-[13.5px] text-ink shadow-lg backdrop-blur-xl"
        >
          <SelectPrimitive.Viewport className="p-1.5">
            {emptyLabel ? <Item value={NONE} label={<span className="text-ink-3">{emptyLabel}</span>} /> : null}
            {options.map((o) => (
              <Item key={o.value} value={o.value} label={o.label} hint={o.hint} />
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}

function Item({ value, label, hint }: { value: string; label: ReactNode; hint?: ReactNode }) {
  return (
    <SelectPrimitive.Item
      value={value}
      className="relative flex cursor-default select-none items-center gap-2 rounded-lg py-2 pl-2.5 pr-8 outline-none data-[highlighted]:bg-ink/[0.055] mobile:py-2.5"
    >
      <SelectPrimitive.ItemText>{label}</SelectPrimitive.ItemText>
      {hint ? <span className="ml-auto text-[12px] text-ink-3">{hint}</span> : null}
      <SelectPrimitive.ItemIndicator className="absolute right-2">
        <Check className="size-3.5" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  );
}

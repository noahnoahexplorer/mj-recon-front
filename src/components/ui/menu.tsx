"use client";

import { Check } from "lucide-react";
import { DropdownMenu as Menu, Popover as PopoverPrimitive, Tooltip as TooltipPrimitive } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";
import { usePortalContainer } from "./portal";

const panel =
  "popover z-50 rounded-xl border border-line bg-surface/95 p-1.5 text-[13.5px] text-ink shadow-lg outline-none backdrop-blur-xl";

/* ------------------------------------------------------------------ dropdown menu */

export const DropdownMenu = Menu.Root;
export const DropdownMenuTrigger = Menu.Trigger;

export function DropdownMenuContent({
  className,
  sideOffset = 6,
  align = "end",
  ...props
}: ComponentProps<typeof Menu.Content>) {
  const container = usePortalContainer();
  return (
    <Menu.Portal container={container}>
      <Menu.Content
        sideOffset={sideOffset}
        align={align}
        collisionBoundary={container ?? []}
        collisionPadding={8}
        className={cn(panel, "min-w-48", className)}
        {...props}
      />
    </Menu.Portal>
  );
}

const itemBase =
  "flex cursor-default select-none items-center gap-2.5 rounded-lg px-2.5 py-2 outline-none mobile:py-2.5 " +
  "data-[highlighted]:bg-ink/[0.055] data-[disabled]:pointer-events-none data-[disabled]:opacity-45 " +
  "[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-ink-3";

export function DropdownMenuItem({
  className,
  tone,
  ...props
}: ComponentProps<typeof Menu.Item> & { tone?: "danger" }) {
  return (
    <Menu.Item
      className={cn(
        itemBase,
        tone === "danger" && "text-danger-ink data-[highlighted]:bg-danger-soft [&_svg]:text-danger-ink",
        className,
      )}
      {...props}
    />
  );
}

export function DropdownMenuCheckItem({
  className,
  checked,
  children,
  ...props
}: ComponentProps<typeof Menu.Item> & { checked: boolean }) {
  return (
    <Menu.Item className={cn(itemBase, "pr-8", className)} {...props}>
      {children}
      {checked ? <Check className="ml-auto -mr-5 text-ink!" /> : null}
    </Menu.Item>
  );
}

export function DropdownMenuLabel({ className, ...props }: ComponentProps<typeof Menu.Label>) {
  return (
    <Menu.Label
      className={cn("px-2.5 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wider text-ink-3", className)}
      {...props}
    />
  );
}

export function DropdownMenuSeparator({ className, ...props }: ComponentProps<typeof Menu.Separator>) {
  return <Menu.Separator className={cn("-mx-1.5 my-1.5 h-px bg-line", className)} {...props} />;
}

/* ------------------------------------------------------------------ popover */

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;
export const PopoverClose = PopoverPrimitive.Close;

export function PopoverContent({
  className,
  sideOffset = 8,
  align = "start",
  collisionPadding = 12,
  ...props
}: ComponentProps<typeof PopoverPrimitive.Content>) {
  const container = usePortalContainer();
  return (
    <PopoverPrimitive.Portal container={container}>
      <PopoverPrimitive.Content
        sideOffset={sideOffset}
        align={align}
        // In the phone preview the screen is the edge to stay inside, not the browser window.
        collisionBoundary={container ?? []}
        collisionPadding={collisionPadding}
        className={cn(panel, "p-3.5", className)}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}

/* ------------------------------------------------------------------ tooltip */

export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <TooltipPrimitive.Provider delayDuration={350} skipDelayDuration={150}>
      {children}
    </TooltipPrimitive.Provider>
  );
}

/** Wrap any focusable element: <Tooltip label="Next day"><button/></Tooltip> */
export function Tooltip({
  label,
  children,
  side = "top",
  shortcut,
}: {
  label: ReactNode;
  children: ReactNode;
  side?: "top" | "bottom" | "left" | "right";
  shortcut?: string;
}) {
  const container = usePortalContainer();
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal container={container}>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={7}
          collisionBoundary={container ?? []}
          collisionPadding={8}
          className="popover z-[60] flex max-w-72 items-center gap-2 rounded-lg bg-ink/95 px-2.5 py-1.5 text-[12px] leading-snug text-white shadow-lg backdrop-blur"
        >
          {label}
          {shortcut ? (
            <kbd className="rounded-xs bg-white/15 px-1 font-mono text-[10.5px] text-white/85">{shortcut}</kbd>
          ) : null}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

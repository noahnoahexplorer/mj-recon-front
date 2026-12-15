"use client";

import { X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useRef, type ComponentProps, type PointerEvent, type ReactNode } from "react";

import { useViewMode } from "@/features/view/context";
import { cn } from "@/lib/utils";
import { usePortalContainer } from "./portal";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

function Overlay({ className }: { className?: string }) {
  return (
    <DialogPrimitive.Overlay className={cn("overlay fixed inset-0 z-50 bg-ink/30 backdrop-blur-[3px]", className)} />
  );
}

function CloseButton({ className }: { className?: string }) {
  return (
    <DialogPrimitive.Close
      className={cn(
        "inline-flex size-8 items-center justify-center rounded-full bg-ink/[0.055] text-ink-2 transition-colors hover:bg-ink/10 hover:text-ink",
        className,
      )}
      aria-label="Close"
    >
      <X className="size-4" />
    </DialogPrimitive.Close>
  );
}

/** The handle on top of a bottom sheet: drag it down to close, like every phone sheet. */
function Grabber() {
  const closeRef = useRef<HTMLButtonElement>(null);
  const startY = useRef<number | null>(null);
  const sheet = () => closeRef.current?.closest<HTMLElement>("[data-sheet]") ?? null;

  function onDown(e: PointerEvent<HTMLDivElement>) {
    startY.current = e.clientY;
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function onMove(e: PointerEvent<HTMLDivElement>) {
    if (startY.current === null) return;
    const el = sheet();
    if (!el) return;
    el.style.transition = "none";
    el.style.transform = `translateY(${Math.max(0, e.clientY - startY.current)}px)`;
  }
  function onUp(e: PointerEvent<HTMLDivElement>) {
    if (startY.current === null) return;
    const dy = Math.max(0, e.clientY - startY.current);
    startY.current = null;
    const el = sheet();
    if (!el) return;
    if (dy > 90) {
      // Let the closing animation start from where the finger left the sheet.
      el.style.setProperty("--sheet-drag", `${dy}px`);
      el.style.transform = "";
      closeRef.current?.click();
    } else {
      el.style.transition = "transform 240ms var(--ease-out-soft)";
      el.style.transform = "";
    }
  }

  return (
    <div
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      className="flex h-7 shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing"
    >
      <span className="h-[5px] w-9 rounded-full bg-ink/15" />
      <DialogPrimitive.Close ref={closeRef} tabIndex={-1} aria-hidden className="sr-only" />
    </div>
  );
}

/**
 * Centered modal. `position="top"` anchors it near the top (command-style dialogs).
 * In mobile mode every dialog is a bottom sheet.
 */
export function DialogContent({
  className,
  children,
  position = "center",
  hideClose = false,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & { position?: "center" | "top"; hideClose?: boolean }) {
  const container = usePortalContainer();
  const mobile = useViewMode() === "mobile";
  return (
    <DialogPrimitive.Portal container={container}>
      <Overlay />
      <div
        className={cn(
          "pointer-events-none fixed inset-0 z-50 flex justify-center",
          mobile
            ? "items-end"
            : cn("overflow-y-auto p-4 sm:p-6", position === "center" ? "items-center" : "items-start pt-[9vh]"),
        )}
      >
        <DialogPrimitive.Content
          data-sheet={mobile ? "" : undefined}
          className={cn(
            "pointer-events-auto relative w-full bg-surface shadow-xl outline-none",
            mobile
              ? "sheet-bottom flex max-h-[92%] flex-col overflow-y-auto rounded-t-[28px] pb-(--safe-bottom)"
              : "dialog max-w-md rounded-2xl border border-line",
            className,
          )}
          {...props}
        >
          {mobile ? <Grabber /> : null}
          {children}
          {hideClose ? null : <CloseButton className={cn("absolute right-3.5", mobile ? "top-4" : "top-3.5")} />}
        </DialogPrimitive.Content>
      </div>
    </DialogPrimitive.Portal>
  );
}

/**
 * A panel for details that keeps the page behind visible: a drawer from the right on desktop, a
 * sheet from the bottom in mobile mode.
 */
export function SheetContent({
  className,
  children,
  hideClose = false,
  side,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & { hideClose?: boolean; side?: "right" | "bottom" }) {
  const container = usePortalContainer();
  const mode = useViewMode();
  const where = side ?? (mode === "mobile" ? "bottom" : "right");
  return (
    <DialogPrimitive.Portal container={container}>
      <Overlay className={where === "bottom" ? undefined : "bg-ink/20 backdrop-blur-[2px]"} />
      <DialogPrimitive.Content
        data-sheet=""
        className={cn(
          "fixed z-50 flex flex-col bg-surface shadow-xl outline-none",
          where === "bottom"
            ? "sheet-bottom inset-x-0 bottom-0 max-h-[92%] rounded-t-[28px] pb-(--safe-bottom)"
            : "sheet inset-y-2 right-2 w-[calc(100%-16px)] max-w-[480px] rounded-2xl border border-line",
          className,
        )}
        {...props}
      >
        {where === "bottom" ? <Grabber /> : null}
        {children}
        {hideClose ? null : <CloseButton className={cn("absolute right-3.5", where === "bottom" ? "top-4" : "top-3.5")} />}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-col gap-1 px-5 pb-1 pt-5 pr-14 mobile:pt-1", className)} {...props} />;
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      className={cn("text-[16px] font-semibold tracking-[-0.02em] text-ink mobile:text-[18px]", className)}
      {...props}
    />
  );
}

export function DialogDescription({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description className={cn("text-[13px] leading-relaxed text-ink-3", className)} {...props} />
  );
}

export function DialogBody({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("px-5 py-4", className)} {...props} />;
}

export function DialogFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex items-center justify-end gap-2 border-t border-line bg-subtle/60 px-5 py-3 desktop:rounded-b-2xl",
        className,
      )}
      {...props}
    />
  );
}

/** For dialogs whose title should be read by screen readers but not shown. */
export function VisuallyHiddenTitle({ children }: { children: ReactNode }) {
  return <DialogPrimitive.Title className="sr-only">{children}</DialogPrimitive.Title>;
}

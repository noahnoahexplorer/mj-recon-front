"use client";

import { ArrowUp, CalendarDays, Check, ChevronDown, PencilLine, Plus, ShieldCheck, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger, Tooltip } from "@/components/ui/menu";
import { Spinner } from "@/components/ui/misc";
import { draftBlockers } from "@/features/appointments/draft";
import { can } from "@/features/auth/permissions";
import { useApp } from "@/features/reference/context";
import { formatDayShort, formatWeekday, relativeDayLabel } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { useAgent } from "../context";
import type { AgentVariant } from "./thread";

/**
 * Where you talk to MJ AI. One box for everything: a booking, a pasted list, a change, a no-show,
 * a question, or a file. The chips above the text say what the message will apply to.
 */
export function Composer({
  variant,
  flush = false,
  autoFocus = false,
}: {
  variant: AgentVariant;
  /** No outer padding: the parent places it (the centred home layout). */
  flush?: boolean;
  /** Ready to type as soon as it appears (desktop home). */
  autoFocus?: boolean;
}) {
  const agent = useAgent();
  const { user, today } = useApp();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);

  const canKey = can(user, "key");
  const canImport = can(user, "import_appt") || can(user, "upload_do") || can(user, "admin");
  const { registerComposer, input: text, openBatch: batch, busy, streaming, contextDate } = agent;
  const batchReady = !!batch && batch.state === "open" && batch.drafts.every((d) => draftBlockers(d).length === 0);
  const canSend = text.trim().length > 0 || batchReady;

  useEffect(
    () =>
      registerComposer((opts) => {
        const el = inputRef.current;
        if (!el) return;
        el.focus();
        if (opts?.select) el.select();
        else el.setSelectionRange(el.value.length, el.value.length);
      }),
    [registerComposer],
  );

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  // Grow with the text, up to a limit.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, variant === "page" ? 220 : 150)}px`;
  }, [text, variant]);

  function submit() {
    if (busy) return;
    const value = text.trim();
    if (!value) {
      // Nothing typed and drafts are waiting: Enter confirms them.
      if (batch && batchReady) agent.saveBatch(batch.id);
      return;
    }
    agent.send(value);
    agent.setInput("");
  }

  const dayLabel = relativeDayLabel(contextDate, today) ?? `${formatWeekday(contextDate)} ${formatDayShort(contextDate)}`;
  const placeholder = batch
    ? "Tell me what to change, or save"
    : canKey
      ? "Book, change or ask anything…"
      : "Ask about appointments or the recon…";

  return (
    <div
      className={cn(
        "shrink-0",
        flush ? "" : variant === "page" ? "px-5 pb-5" : variant === "dock" ? "px-3 pb-3" : "px-3 pb-2.5",
      )}
    >
      <div className={cn("mx-auto w-full", variant === "page" && !flush && "max-w-[780px]")}>
        <div
          className={cn(
            "ai-frame rounded-[26px] bg-surface/92 backdrop-blur-xl transition-shadow duration-300",
            focused || busy ? "shadow-glow [--ai-frame-opacity:1]" : "shadow-lg [--ai-frame-opacity:0.55]",
            busy && "ai-working",
          )}
        >
          {canKey || batch ? (
            <div className="flex flex-wrap items-center gap-1.5 px-3 pt-2.5">
              {batch ? (
                <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-accent-soft px-2.5 text-[12px] font-medium text-accent-ink">
                  <PencilLine className="size-3.5" />
                  Changing {batch.drafts.length === 1 ? "the draft" : `${batch.drafts.length} drafts`} above
                </span>
              ) : (
                <Popover open={dateOpen} onOpenChange={setDateOpen}>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className={cn(
                        "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium transition-colors",
                        contextDate === today ? "bg-ink/[0.055] text-ink-2 hover:bg-ink/[0.09]" : "bg-accent-soft text-accent-ink",
                      )}
                      aria-label={`Bookings without a date go to ${dayLabel}. Change the day`}
                    >
                      <CalendarDays className="size-3.5" />
                      Booking for {dayLabel}
                      <ChevronDown className="size-3 opacity-60" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent side="top" align="start">
                    <Calendar
                      value={contextDate}
                      today={today}
                      onSelect={(day) => {
                        agent.setContextDate(day === today ? null : day);
                        setDateOpen(false);
                        inputRef.current?.focus();
                      }}
                    />
                    <p className="mt-2 max-w-[252px] text-[11.5px] leading-snug text-ink-3">
                      Used only when your message gives no date.
                    </p>
                  </PopoverContent>
                </Popover>
              )}
            </div>
          ) : null}

          <textarea
            ref={inputRef}
            value={text}
            onChange={(e) => agent.setInput(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              // On a touch keyboard Enter is a new line (lists are pasted and typed); the button sends.
              if (window.matchMedia("(pointer: coarse)").matches) return;
              e.preventDefault();
              submit();
            }}
            rows={1}
            data-agent-input
            placeholder={placeholder}
            aria-label="Message MJ AI"
            className={cn(
              "block max-h-[220px] w-full resize-none bg-transparent px-4 pb-1 text-[15px] leading-relaxed text-ink outline-none placeholder:text-ink-3 mobile:text-[16px]",
              canKey || batch ? "pt-2" : "pt-3.5",
            )}
          />

          <div className="flex items-center gap-1.5 px-2 pb-2 pt-0.5">
            {canImport ? (
              <>
                <Tooltip label="Attach the DO listing or the appointment sheet (.xlsx)">
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={busy}
                    aria-label="Attach an Excel file"
                    className="inline-flex size-9 items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-ink/[0.06] hover:text-ink disabled:opacity-40"
                  >
                    <Plus className="size-5" />
                  </button>
                </Tooltip>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".xlsx,.xlsm,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) agent.attach(file);
                  }}
                />
              </>
            ) : null}
            <span className="flex min-w-0 flex-1 items-center gap-1.5 pl-1 text-[11.5px] text-ink-4">
              <ShieldCheck className="size-3.5 shrink-0" />
              <span className="truncate">NRIC and phone numbers are never sent to the AI</span>
            </span>
            <button
              type="button"
              onClick={streaming ? agent.stop : submit}
              disabled={busy ? !streaming : !canSend}
              aria-label={streaming ? "Stop" : text.trim() ? "Send" : batchReady ? "Save the drafts" : "Send"}
              className={cn(
                "inline-flex size-9 shrink-0 items-center justify-center rounded-full transition-[background-color,box-shadow,transform,opacity] duration-200 active:scale-95",
                busy
                  ? "bg-ink text-white"
                  : canSend
                    ? "bg-ai text-white shadow-[inset_0_1px_0_oklch(1_0_0/0.3),0_6px_16px_-6px_oklch(0.6_0.24_292/0.8)]"
                    : "bg-ink/[0.07] text-ink-4",
              )}
            >
              {streaming ? (
                <Square className="size-3 fill-current" />
              ) : busy ? (
                <Spinner />
              ) : !text.trim() && batchReady ? (
                <Check className="size-[18px]" strokeWidth={2.6} />
              ) : (
                <ArrowUp className="size-[18px]" strokeWidth={2.6} />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

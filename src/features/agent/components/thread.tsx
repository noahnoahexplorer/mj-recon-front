"use client";

import { FileSpreadsheet } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Orb } from "@/components/ui/misc";
import { maskIdsForDisplay } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAgent } from "../context";
import type { AgentMessage, UserMessage } from "../types";
import { DraftsBlock, EditsBlock, ImportBlock, StatusBlock, TextBlock } from "./blocks";

export type AgentVariant = "page" | "dock" | "mobile";

function UserBubble({ message }: { message: UserMessage }) {
  const [open, setOpen] = useState(false);
  // What the person typed, with any NRIC shown masked: the full number never sits on screen.
  const text = maskIdsForDisplay(message.text);
  const long = text.length > 420 || text.split("\n").length > 7;
  return (
    <div className="flex justify-end pl-10">
      <div className="max-w-full rounded-[22px] rounded-br-[8px] bg-ink px-4 py-2.5 text-white shadow-[0_1px_2px_oklch(0.2_0.03_280/0.3),0_8px_20px_-10px_oklch(0.2_0.03_280/0.55)]">
        {message.file ? (
          <p className="flex items-center gap-2 text-[14px] font-medium">
            <FileSpreadsheet className="size-4 shrink-0 opacity-80" />
            <span className="[overflow-wrap:anywhere]">{message.file}</span>
          </p>
        ) : null}
        {text ? (
          <p
            className={cn(
              "whitespace-pre-wrap text-[14.5px] leading-relaxed [overflow-wrap:anywhere] mobile:text-[15.5px]",
              long && !open && "line-clamp-6",
            )}
          >
            {text}
          </p>
        ) : null}
        {long ? (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="mt-1 text-[12px] font-medium text-white/60 hover:text-white"
          >
            {open ? "Show less" : "Show all"}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function AgentTurn({ message, first }: { message: Exclude<AgentMessage, UserMessage>; first: boolean }) {
  const working = message.kind === "working" || (message.kind === "text" && !message.done);
  return (
    <div className="flex flex-col gap-2">
      {first ? (
        <div className="flex items-center gap-2">
          <Orb size={18} thinking={working} />
          <span className="text-[12.5px] font-semibold tracking-[-0.01em] text-ink-2">MJ AI</span>
        </div>
      ) : null}
      {message.kind === "working" ? (
        <p className="shimmer-text text-[14.5px] font-medium mobile:text-[15.5px]">{message.label}</p>
      ) : message.kind === "text" ? (
        <TextBlock message={message} />
      ) : message.kind === "drafts" ? (
        <DraftsBlock message={message} />
      ) : message.kind === "status" ? (
        <StatusBlock message={message} />
      ) : message.kind === "edits" ? (
        <EditsBlock message={message} />
      ) : (
        <ImportBlock message={message} />
      )}
    </div>
  );
}

/**
 * The conversation. Empty, it shows the greeting; otherwise the turns, newest at the bottom, and
 * it follows the newest one unless the person has scrolled up to read.
 */
export function Thread({ variant, hero }: { variant: AgentVariant; hero: ReactNode }) {
  const { messages } = useAgent();
  const boxRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const count = useRef(0);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    // A new turn always comes into view; while one streams, follow only if still at the bottom.
    if (messages.length > count.current) stick.current = true;
    count.current = messages.length;
    if (stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  if (messages.length === 0) {
    return <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">{hero}</div>;
  }

  return (
    <div
      ref={boxRef}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
      }}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
    >
      <div
        className={cn(
          "mx-auto flex w-full flex-col gap-4",
          variant === "page" ? "max-w-[780px] px-5 pb-6 pt-8" : "px-3.5 pb-4 pt-4",
        )}
      >
        {messages.map((m, i) => (
          <motion.div
            key={m.role === "user" ? m.id : `${m.id}:${m.kind}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          >
            {m.role === "user" ? (
              <UserBubble message={m} />
            ) : (
              <AgentTurn message={m} first={i === 0 || messages[i - 1].role === "user"} />
            )}
          </motion.div>
        ))}
      </div>
    </div>
  );
}

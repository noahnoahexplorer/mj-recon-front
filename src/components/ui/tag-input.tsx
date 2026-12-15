"use client";

import { X } from "lucide-react";
import { useState, type KeyboardEvent } from "react";

import { cn } from "@/lib/utils";

/**
 * A field holding several short values (document numbers, other names). Enter, comma or leaving
 * the field adds what was typed; Backspace on an empty field removes the last value.
 */
export function TagInput({
  value,
  onChange,
  placeholder,
  transform,
  id,
  mono = false,
  className,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  /** Normalise a typed value before adding (e.g. upper-case). */
  transform?: (raw: string) => string;
  id?: string;
  mono?: boolean;
  className?: string;
}) {
  const [text, setText] = useState("");

  function commit(raw: string) {
    const parts = raw
      .split(/[,\n]+/)
      .map((p) => (transform ? transform(p.trim()) : p.trim()))
      .filter(Boolean);
    if (!parts.length) return;
    const next = [...value];
    for (const p of parts) if (!next.includes(p)) next.push(p);
    onChange(next);
    setText("");
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      if (text.trim()) {
        e.preventDefault();
        commit(text);
      }
    } else if (e.key === "Backspace" && !text && value.length) {
      onChange(value.slice(0, -1));
    }
  }

  return (
    <div
      className={cn(
        "flex min-h-8.5 w-full flex-wrap items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-1 shadow-xs transition-[border-color,box-shadow] duration-150",
        "hover:border-line-strong focus-within:border-accent/60 focus-within:ring-3 focus-within:ring-accent/12",
        className,
      )}
    >
      {value.map((v) => (
        <span
          key={v}
          className={cn(
            "inline-flex h-5.5 items-center gap-1 rounded-sm bg-muted pl-1.5 pr-0.5 text-[12px] text-ink",
            mono && "font-mono text-[11.5px]",
          )}
        >
          {v}
          <button
            type="button"
            onClick={() => onChange(value.filter((x) => x !== v))}
            aria-label={`Remove ${v}`}
            className="inline-flex size-4 items-center justify-center rounded-xs text-ink-3 hover:bg-line hover:text-ink"
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        id={id}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => commit(text)}
        onPaste={(e) => {
          const pasted = e.clipboardData.getData("text");
          if (/[,\n]/.test(pasted)) {
            e.preventDefault();
            commit(pasted);
          }
        }}
        placeholder={value.length ? "" : placeholder}
        className={cn(
          "h-6 min-w-24 flex-1 bg-transparent px-1 text-[13px] outline-none placeholder:text-ink-3",
          mono && "font-mono text-[12px]",
        )}
      />
    </div>
  );
}

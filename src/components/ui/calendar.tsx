"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";

import {
  addDays,
  addMonths,
  formatDayFull,
  formatMonth,
  startOfMonth,
  startOfWeek,
  type IsoDate,
} from "@/lib/dates";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

/**
 * Month grid for picking one day. Weeks start on Monday. `counts` draws a dot under days that
 * have appointments, so staff can see busy days before clicking.
 */
export function Calendar({
  value,
  onSelect,
  today,
  counts,
  onMonthChange,
}: {
  value: IsoDate | null;
  onSelect: (day: IsoDate) => void;
  today: IsoDate;
  counts?: Record<IsoDate, number>;
  onMonthChange?: (monthStart: IsoDate) => void;
}) {
  const [month, setMonth] = useState(startOfMonth(value ?? today));
  const gridStart = startOfWeek(month);
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));

  function go(delta: number) {
    const next = addMonths(month, delta);
    setMonth(next);
    onMonthChange?.(next);
  }

  return (
    <div className="w-[252px] select-none">
      <div className="mb-2 flex items-center justify-between">
        <span className="pl-1 text-[13px] font-semibold text-ink">{formatMonth(month)}</span>
        <span className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => go(-1)}
            aria-label="Previous month"
            className="inline-flex size-7 items-center justify-center rounded-md text-ink-3 hover:bg-muted hover:text-ink"
          >
            <ChevronLeft className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => go(1)}
            aria-label="Next month"
            className="inline-flex size-7 items-center justify-center rounded-md text-ink-3 hover:bg-muted hover:text-ink"
          >
            <ChevronRight className="size-4" />
          </button>
        </span>
      </div>
      <div className="grid grid-cols-7 gap-y-0.5 text-center">
        {WEEKDAYS.map((d, i) => (
          <span key={i} className="pb-1 text-[11px] font-medium text-ink-4">
            {d}
          </span>
        ))}
        {days.map((day) => {
          const inMonth = day.slice(0, 7) === month.slice(0, 7);
          const selected = day === value;
          const isToday = day === today;
          const count = counts?.[day] ?? 0;
          return (
            <button
              key={day}
              type="button"
              onClick={() => onSelect(day)}
              aria-label={formatDayFull(day) + (count ? `, ${count} appointments` : "")}
              aria-pressed={selected}
              className={cn(
                "tnum relative mx-auto flex size-8 items-center justify-center rounded-md text-[12.5px] transition-colors",
                selected
                  ? "bg-ink font-semibold text-white"
                  : cn(
                      "hover:bg-muted",
                      inMonth ? "text-ink" : "text-ink-4",
                      isToday && "font-semibold text-accent-ink ring-1 ring-inset ring-accent-line",
                    ),
              )}
            >
              {Number(day.slice(8))}
              {count > 0 ? (
                <span
                  className={cn(
                    "absolute bottom-1 size-1 rounded-full",
                    selected ? "bg-white/80" : "bg-accent/70",
                  )}
                />
              ) : null}
            </button>
          );
        })}
      </div>
      <div className="mt-2 border-t border-line pt-2">
        <button
          type="button"
          onClick={() => {
            setMonth(startOfMonth(today));
            onSelect(today);
          }}
          className="w-full rounded-md py-1 text-[12.5px] font-medium text-ink-2 hover:bg-muted hover:text-ink"
        >
          Today
        </button>
      </div>
    </div>
  );
}

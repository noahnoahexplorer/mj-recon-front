"use client";

import { Command } from "cmdk";
import { Plus, Search } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/menu";
import { useApp } from "@/features/reference/context";
import { categoryHue, type Treatment } from "@/features/reference/types";
import { friendlyName } from "@/lib/format";
import type { ApptDraftItem } from "../types";

/**
 * Search the catalog by name, code or any alias staff use ("aot" finds Antioxidant IV).
 * Text that is not in the catalog can still be added as written; it is flagged for review.
 */
export function TreatmentPicker({
  onPick,
  exclude,
  children,
}: {
  onPick: (item: ApptDraftItem) => void;
  /** Codes already on the appointment (hidden from the list). */
  exclude: readonly (string | null)[];
  children?: ReactNode;
}) {
  const { treatments } = useApp();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const groups = useMemo(() => {
    const taken = new Set(exclude);
    const map = new Map<string, Treatment[]>();
    for (const t of treatments) {
      if (!t.active || taken.has(t.code)) continue;
      const key = t.category || "Other";
      const list = map.get(key);
      if (list) list.push(t);
      else map.set(key, [t]);
    }
    return [...map.entries()];
  }, [treatments, exclude]);

  function pick(item: ApptDraftItem) {
    onPick(item);
    setQuery("");
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {children ?? (
          <button
            type="button"
            className="inline-flex h-6 items-center gap-1 rounded-full border border-dashed border-line-strong px-2 text-[12px] font-medium text-ink-2 transition-colors hover:border-ink-3 hover:bg-subtle hover:text-ink"
          >
            <Plus className="size-3" />
            Add treatment
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent className="w-[300px] p-0" align="start">
        <Command label="Add a treatment" loop>
          <div className="flex items-center gap-2 border-b border-line px-2.5">
            <Search className="size-3.5 shrink-0 text-ink-3" />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              placeholder="Search name, code or alias…"
              className="h-9 w-full bg-transparent text-[13px] outline-none placeholder:text-ink-3"
            />
          </div>
          <Command.List className="max-h-64 overflow-y-auto p-1">
            <Command.Empty className="px-2 py-3 text-center text-[12.5px] text-ink-3">
              Nothing in the catalog matches.
            </Command.Empty>
            {groups.map(([category, list]) => (
              <Command.Group
                key={category}
                heading={category}
                className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-ink-4"
              >
                {list.map((t) => (
                  <Command.Item
                    key={t.code}
                    value={t.name}
                    keywords={[t.code, ...t.aliases]}
                    onSelect={() => pick({ code: t.code, raw: t.name, sessionNo: null, sessionTotal: null })}
                    className="flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-[13px] data-[selected=true]:bg-muted"
                  >
                    <span data-hue={categoryHue(t.category)} className="size-2 shrink-0 rounded-full bg-(--hue)" />
                    <span className="min-w-0 flex-1 truncate">{friendlyName(t.name)}</span>
                    {t.requiresDo ? null : <Badge tone="neutral">No DO</Badge>}
                  </Command.Item>
                ))}
              </Command.Group>
            ))}
            {query.trim() ? (
              <Command.Item
                value={`as written ${query}`}
                forceMount
                onSelect={() => pick({ code: null, raw: query.trim(), sessionNo: null, sessionTotal: null })}
                className="mt-1 flex cursor-default items-center gap-2 rounded-md border-t border-line px-2 py-2 text-[12.5px] text-ink-2 data-[selected=true]:bg-muted"
              >
                <Plus className="size-3.5 text-ink-3" />
                Add “{query.trim()}” as written
              </Command.Item>
            ) : null}
          </Command.List>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

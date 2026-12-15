"use client";

import { CircleHelp, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { useApp } from "@/features/reference/context";
import { categoryHue } from "@/features/reference/types";
import { friendlyName } from "@/lib/format";
import { cn } from "@/lib/utils";
import { sessionLabel } from "../draft";

type ChipItem = { code: string | null; raw: string; sessionNo: number | null; sessionTotal: number | null };

/**
 * One treatment on an appointment: the standard catalog name, coloured by category, with the
 * session ("3/6") when known. Text Claude or the sheet could not map shows dashed, as written.
 */
export function TreatmentChip({
  item,
  onRemove,
  className,
  size = "sm",
}: {
  item: ChipItem;
  onRemove?: () => void;
  className?: string;
  size?: "sm" | "md";
}) {
  const { treatmentByCode } = useApp();
  const t = item.code ? treatmentByCode.get(item.code) : undefined;
  const session = sessionLabel(item);

  if (!t) {
    return (
      <Badge
        tone="warn"
        className={cn("border-dashed", size === "md" && "h-6 px-2 text-[12px]", className)}
        title="Not in the catalog yet: pick a treatment or leave as text"
      >
        <CircleHelp />
        <span className="max-w-44 truncate">{item.raw || "Unknown treatment"}</span>
        {onRemove ? <RemoveButton onRemove={onRemove} /> : null}
      </Badge>
    );
  }
  return (
    <Badge
      tone="hue"
      data-hue={categoryHue(t.category)}
      className={cn(size === "md" && "h-6 px-2 text-[12px]", className)}
      title={item.raw && item.raw.toLowerCase() !== t.name.toLowerCase() ? `Written as “${item.raw}”` : undefined}
    >
      <span className="max-w-52 truncate">{friendlyName(t.name)}</span>
      {session ? <span className="tnum opacity-70">{session}</span> : null}
      {onRemove ? <RemoveButton onRemove={onRemove} /> : null}
    </Badge>
  );
}

function RemoveButton({ onRemove }: { onRemove: () => void }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onRemove();
      }}
      aria-label="Remove treatment"
      className="-mr-1 inline-flex size-4 items-center justify-center rounded-full opacity-60 hover:bg-ink/10 hover:opacity-100"
    >
      <X className="size-3" />
    </button>
  );
}

/** MJO / STAFF / FOC. */
export function TagChip({ tag, className }: { tag: string; className?: string }) {
  const tone = tag === "MJO" ? "info" : tag === "FOC" ? "accent" : "neutral";
  return (
    <Badge tone={tone} className={cn("font-semibold tracking-wide", className)}>
      {tag}
    </Badge>
  );
}

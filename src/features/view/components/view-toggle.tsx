"use client";

import { Monitor, Smartphone } from "lucide-react";

import { Segmented } from "@/components/ui/segmented";
import { useView } from "../context";

/** Desktop | Mobile. The choice is remembered on this device. */
export function ViewToggle({ className }: { className?: string }) {
  const { mode, setMode } = useView();
  return (
    <Segmented
      label="View mode"
      value={mode}
      onChange={setMode}
      size="sm"
      stretch
      className={className}
      options={[
        {
          value: "desktop",
          label: (
            <span className="inline-flex items-center gap-1.5">
              <Monitor className="size-3.5" />
              Desktop
            </span>
          ),
        },
        {
          value: "mobile",
          label: (
            <span className="inline-flex items-center gap-1.5">
              <Smartphone className="size-3.5" />
              Mobile
            </span>
          ),
        },
      ]}
    />
  );
}

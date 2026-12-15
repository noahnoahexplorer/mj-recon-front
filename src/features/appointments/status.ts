import type { BadgeTone } from "@/components/ui/badge";
import type { ApptStatus } from "./types";

export const STATUS_META: Record<
  ApptStatus,
  {
    label: string;
    tone: BadgeTone;
    /** Button text for setting this status. Never a bare "Cancel": next to a proposal that reads as "dismiss". */
    action: string;
    inactive: boolean;
  }
> = {
  scheduled: { label: "Scheduled", tone: "outline", action: "Back to scheduled", inactive: false },
  done: { label: "Done", tone: "ok", action: "Mark done", inactive: false },
  no_show: { label: "No-show", tone: "danger", action: "Mark no-show", inactive: true },
  cancelled: { label: "Cancelled", tone: "neutral", action: "Mark cancelled", inactive: true },
  postponed: { label: "Postponed", tone: "warn", action: "Mark postponed", inactive: true },
};

/** Order used on the board: active bookings by time first, then the ones that did not happen. */
export function isInactive(status: ApptStatus) {
  return STATUS_META[status].inactive;
}

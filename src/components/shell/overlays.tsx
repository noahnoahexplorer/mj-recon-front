"use client";

import type { ReactNode } from "react";

import { ManualBookingDialog } from "@/features/agent/components/manual-dialog";
import { ApptSheetProvider } from "@/features/appointments/sheet-context";
import { ImportDialog } from "@/features/imports/components/import-dialog";

/**
 * Everything that can open over a page, mounted once per shell: the appointment sheet, the form
 * for keying one in by hand, and the import dialog. It lives inside the shell (not above it) so
 * that in the phone preview these open inside the phone.
 */
export function ShellOverlays({ children }: { children: ReactNode }) {
  return (
    <ApptSheetProvider>
      {children}
      <ManualBookingDialog />
      <ImportDialog />
    </ApptSheetProvider>
  );
}

"use client";

import { RotateCcw, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";

/** Shown inside the app shell when a screen fails to load. Nothing was changed by the failure. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex flex-1 items-center justify-center">
      <EmptyState
        icon={<TriangleAlert />}
        title="This screen couldn't load"
        action={
          <Button variant="primary" onClick={reset}>
            <RotateCcw />
            Try again
          </Button>
        }
      >
        Nothing was changed. If it keeps happening, check that the database is running, then tell your admin
        {error.digest ? ` (reference ${error.digest})` : ""}.
      </EmptyState>
    </div>
  );
}

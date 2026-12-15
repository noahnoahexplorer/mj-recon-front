import "server-only";

import { cache } from "react";

import type { ReconCounts } from "@/features/intake/types";
import { lastListingRange, runReconFor } from "@/features/recon/run";
import type { IsoDate } from "@/lib/dates";

/** Where the reconciliation stands for the latest DO listing: the numbers the home screen leads with. */
export type ReconPulse = {
  from: IsoDate;
  to: IsoDate;
  counts: ReconCounts & { toCheck: number };
};

/**
 * The same run the Reconciliation page does, reduced to its counts, so the home screen and the
 * page can never disagree. Null until a DO listing has been uploaded. Run once per request.
 */
export const getReconPulse = cache(async (): Promise<ReconPulse | null> => {
  const last = await lastListingRange();
  if (!last) return null;
  const { summary } = await runReconFor(last.from, last.to);
  return {
    from: last.from,
    to: last.to,
    counts: {
      noDo: summary.noDo,
      notTally: summary.notTally,
      doOnly: summary.doOnly,
      tally: summary.tally,
      notChecked: summary.notChecked,
      toCheck: summary.toCheck,
    },
  };
});

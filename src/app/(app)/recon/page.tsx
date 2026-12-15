import type { Metadata } from "next";
import { Suspense } from "react";

import { PageLoading } from "@/components/page-loading";
import { requireUser } from "@/features/auth/session";
import { ReconMobile } from "@/features/recon/components/recon-mobile";
import { ReconView } from "@/features/recon/components/recon-view";
import { lastListingRange, loadReconData } from "@/features/recon/run";
import { getViewMode } from "@/features/view/mode";
import { endOfMonth, isIsoDate, startOfMonth, todayIso } from "@/lib/dates";

export const metadata: Metadata = { title: "Reconciliation" };

export default function ReconPage({ searchParams }: PageProps<"/recon">) {
  return (
    <Suspense fallback={<PageLoading rows={7} label="Running the reconciliation" />}>
      <ReconData searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function ReconData({ searchParams }: Pick<PageProps<"/recon">, "searchParams">) {
  await requireUser();
  const [sp, mode] = await Promise.all([searchParams, getViewMode()]);
  let from = one(sp.from);
  let to = one(sp.to);
  if (!isIsoDate(from) || !isIsoDate(to) || from > to) {
    // No period given: the dates of the latest DO listing, like "/recon" on its own in the bot.
    const last = await lastListingRange();
    const today = todayIso();
    from = last?.from ?? startOfMonth(today);
    to = last?.to ?? endOfMonth(today);
  }
  const data = await loadReconData(from, to);
  // The same rows either way: a card each on the phone, the flat table on a computer.
  return mode === "mobile" ? <ReconMobile key={`${from}:${to}`} data={data} /> : <ReconView key={`${from}:${to}`} data={data} />;
}

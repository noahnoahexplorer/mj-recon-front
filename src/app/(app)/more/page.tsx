import type { Metadata } from "next";
import { Suspense } from "react";

import { PageLoading } from "@/components/page-loading";
import { requireUser } from "@/features/auth/session";
import { MoreView } from "@/features/more/more-view";

export const metadata: Metadata = { title: "More" };

/** The phone's fourth tab: the pages without a tab, importing, the view switch and the account. */
export default function MorePage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <More />
    </Suspense>
  );
}

async function More() {
  await requireUser();
  return <MoreView />;
}

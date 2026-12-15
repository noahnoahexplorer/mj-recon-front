import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { SetupForm } from "@/features/auth/components/auth-forms";
import { needsSetup } from "@/features/auth/setup";

export const metadata: Metadata = { title: "First-time setup" };

export default function SetupPage() {
  return (
    <>
      <h1 className="text-[18px] font-semibold text-ink">First-time setup</h1>
      <p className="mb-5 mt-1 text-[13px] leading-relaxed text-ink-3">
        Create the first admin account. After this, the admin adds everyone else from the Team page.
      </p>
      <Suspense
        fallback={
          <div className="flex flex-col gap-4" aria-hidden>
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
            <Skeleton className="h-10" />
          </div>
        }
      >
        <SetupGate />
      </Suspense>
    </>
  );
}

async function SetupGate() {
  // Always decided at request time: the answer changes the moment the first admin exists.
  await connection();
  if (await needsSetup()) return <SetupForm />;
  return (
    <div className="flex flex-col gap-4">
      <p className="rounded-md border border-ok-line bg-ok-soft px-3 py-2.5 text-[13px] leading-relaxed text-ok-ink">
        Setup is complete. An admin account already exists, so this page is closed.
      </p>
      <Button asChild variant="primary" size="lg">
        <Link href="/login">Go to sign in</Link>
      </Button>
    </div>
  );
}

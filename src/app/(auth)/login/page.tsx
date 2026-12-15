import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/misc";
import { SignInForm } from "@/features/auth/components/auth-forms";
import { needsSetup } from "@/features/auth/setup";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <>
      <h1 className="text-[18px] font-semibold text-ink">Sign in</h1>
      <p className="mb-5 mt-1 text-[13px] text-ink-3">Use the account your admin created for you.</p>
      {/* The form reads ?next= from the URL, which is only known at request time. */}
      <Suspense fallback={<FormSkeleton />}>
        <SignInForm />
      </Suspense>
      <Suspense fallback={null}>
        <SetupHint />
      </Suspense>
    </>
  );
}

/** The way into first-time setup, shown only while no admin account exists yet. */
async function SetupHint() {
  await connection();
  // An optional hint: if the check itself fails, the sign-in form must still work.
  const show = await needsSetup().catch(() => false);
  if (!show) return null;
  return (
    <p className="mt-5 text-center text-[12px] text-ink-3">
      First time on this server?{" "}
      <Link href="/setup" className="font-medium text-ink-2 underline-offset-4 hover:underline">
        Set up the admin account
      </Link>
    </p>
  );
}

function FormSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <Skeleton className="h-16" />
      <Skeleton className="h-16" />
      <Skeleton className="h-10" />
    </div>
  );
}

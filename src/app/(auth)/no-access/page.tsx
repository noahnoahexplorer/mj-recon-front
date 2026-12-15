import type { Metadata } from "next";

import { Button } from "@/components/ui/button";
import { signOutAction } from "@/features/auth/actions";

export const metadata: Metadata = { title: "No access" };

export default function NoAccessPage() {
  return (
    <>
      <h1 className="text-[18px] font-semibold text-ink">No access</h1>
      <p className="mb-5 mt-1 text-[13px] leading-relaxed text-ink-3">
        You are signed in, but this account has not been given a role or has been switched off. Ask your admin
        to check the Team page, then sign in again.
      </p>
      <form action={signOutAction}>
        <Button type="submit" variant="primary" size="lg" className="w-full">
          Sign out
        </Button>
      </form>
    </>
  );
}

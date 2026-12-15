import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Orb } from "@/components/ui/misc";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 px-4 text-center">
      <Orb size={52} />
      <div>
        <h1 className="title text-[34px] text-ink">That page doesn&apos;t exist</h1>
        <p className="mt-2 text-[14px] text-ink-3">The link may be old, or the address was mistyped.</p>
      </div>
      <Button asChild variant="primary" size="lg">
        <Link href="/">Back to MJ AI</Link>
      </Button>
    </div>
  );
}

import { Orb } from "@/components/ui/misc";
import { APP_NAME } from "@/lib/env";
import { cn } from "@/lib/utils";

/** The product mark is the AI itself: the orb. */
export function BrandMark({ size = 28, className }: { size?: number; className?: string }) {
  return <Orb size={size} className={className} />;
}

export function Brand({ className, subtitle, size = 28 }: { className?: string; subtitle?: string; size?: number }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <BrandMark size={size} />
      <span className="flex flex-col leading-none">
        <span className="text-[15.5px] font-semibold tracking-[-0.025em] text-ink">{APP_NAME}</span>
        {subtitle ? <span className="mt-1 text-[11.5px] text-ink-3">{subtitle}</span> : null}
      </span>
    </span>
  );
}

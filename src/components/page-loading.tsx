import { Skeleton } from "@/components/ui/misc";

/**
 * What a page shows while its data streams in. It is part of the instant static shell, where the
 * view mode is not known yet, so it is shaped to sit well in both: a title and a few soft rows.
 */
export function PageLoading({ rows = 5, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 px-5 pb-6 pt-6 mobile:px-4 mobile:pt-3" aria-busy="true" aria-label={label}>
      <Skeleton className="h-8 w-52 rounded-lg" />
      <Skeleton className="h-10 w-full max-w-xl rounded-full" />
      <div className="mt-1 flex flex-col gap-2.5">
        {Array.from({ length: rows }, (_, i) => (
          <Skeleton key={i} className="h-[72px] w-full rounded-2xl" />
        ))}
      </div>
    </div>
  );
}

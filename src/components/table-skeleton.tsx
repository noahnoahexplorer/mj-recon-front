import { Skeleton } from "@/components/ui/misc";

/** Placeholder for a page that is a title, a toolbar and a table. */
export function TableSkeleton({ label, rows = 10 }: { label: string; rows?: number }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-busy="true" aria-label={label}>
      <div className="flex flex-col gap-3 px-4 pb-3 pt-4 sm:px-6 sm:pt-5">
        <div className="flex items-center gap-3">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="ml-auto h-8.5 w-48 rounded-md" />
        </div>
        <Skeleton className="h-8.5 w-[420px] max-w-full rounded-md" />
      </div>
      <div className="border-t border-line">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-4 border-b border-line/70 px-4 py-3 sm:px-6">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-5 w-24 rounded-full" />
            <Skeleton className="h-4 flex-1" />
          </div>
        ))}
      </div>
    </div>
  );
}

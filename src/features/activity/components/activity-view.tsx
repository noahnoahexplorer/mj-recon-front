"use client";

import { History } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { Badge } from "@/components/ui/badge";
import { Avatar, EmptyState, Spark } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { formatStamp } from "@/lib/dates";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils";
import { describeAudit } from "../describe";
import type { ActivityEntry, AiUsage } from "../queries";

type Via = "all" | "human" | "ai" | "import";

const KIND_LABEL: Record<string, string> = {
  parse: "bookings read",
  correct: "corrections",
  ask: "questions",
  match: "match suggestions",
};

export function ActivityView({ entries, via, usage }: { entries: ActivityEntry[]; via: Via; usage: AiUsage | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pb-3 pt-4 sm:px-6 sm:pt-5">
        <div className="min-w-0">
          <h1 className="title text-[30px] text-ink">Activity</h1>
          <p className="mt-1.5 text-[13.5px] text-ink-3">
            Every change, who made it, and whether it came from staff, MJ AI or an import.
          </p>
        </div>
        <Segmented
          label="Filter by source"
          className="ml-auto"
          value={via}
          onChange={(v) => start(() => router.push(v === "all" ? "/activity" : `/activity?via=${v}`))}
          options={[
            { value: "all", label: "All" },
            { value: "human", label: "Staff" },
            { value: "ai", label: "MJ AI" },
            { value: "import", label: "Imports" },
          ]}
        />
      </header>

      {usage ? (
        <section className="mx-4 mb-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-lg bg-subtle px-3 py-2 text-[12.5px] text-ink-2 sm:mx-6">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink">
            <Spark className="size-3.5" />
            MJ AI, last 30 days
          </span>
          <span className="tnum">
            {formatCount(usage.calls)} requests{usage.failed ? ` (${usage.failed} failed)` : ""}
          </span>
          <span className="tnum">
            {formatCount(usage.inputTokens)} tokens in · {formatCount(usage.outputTokens)} out
            {usage.cacheReadTokens ? ` · ${formatCount(usage.cacheReadTokens)} from cache` : ""}
          </span>
          {usage.byKind.length ? (
            <span className="text-ink-3">{usage.byKind.map((k) => `${k.calls} ${KIND_LABEL[k.kind] ?? k.kind}`).join(" · ")}</span>
          ) : null}
          {usage.model ? <span className="ml-auto font-mono text-[11.5px] text-ink-3">{usage.model}</span> : null}
        </section>
      ) : null}

      {entries.length === 0 ? (
        <div className="flex flex-1 items-center justify-center">
          <EmptyState icon={<History />} title="Nothing here yet">
            Changes will be listed here as soon as someone books, edits, imports or records a decision.
          </EmptyState>
        </div>
      ) : (
        <ol className={cn("border-t border-line transition-opacity", pending && "opacity-55")}>
          {entries.map((e) => {
            const text = describeAudit(e.action, e.detail);
            const apptId = e.entity === "appointment" && e.entityId && /^\d+$/.test(e.entityId) ? e.entityId : null;
            return (
              <li key={e.id} className="flex items-start gap-3 border-b border-line/70 px-4 py-2.5 sm:px-6">
                <Avatar name={e.actorName} className="mt-0.5 size-6 text-[9.5px]" />
                <div className="min-w-0 flex-1 text-[12.5px] leading-snug">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-medium text-ink">{text.title}</span>
                    {apptId ? (
                      <Link
                        href={`/schedule?appt=${apptId}`}
                        className="tnum font-mono text-[11.5px] text-ink-3 underline-offset-2 hover:text-ink hover:underline"
                      >
                        #{apptId}
                      </Link>
                    ) : null}
                    {e.via === "ai" ? (
                      <Badge tone="accent">
                        <Spark className="size-3" />
                        MJ AI
                      </Badge>
                    ) : e.via === "import" ? (
                      <Badge tone="info">Import</Badge>
                    ) : e.via === "system" ? (
                      <Badge>System</Badge>
                    ) : null}
                  </p>
                  {text.detail ? <p className="text-ink-3 [overflow-wrap:anywhere]">{text.detail}</p> : null}
                </div>
                <div className="shrink-0 text-right text-[11.5px] leading-snug text-ink-3">
                  <p className="tnum">{formatStamp(e.ts)}</p>
                  <p>{e.actorName}</p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {entries.length >= 150 ? (
        <p className="px-6 py-3 text-center text-[12px] text-ink-3">Showing the latest 150 entries.</p>
      ) : null}
    </div>
  );
}

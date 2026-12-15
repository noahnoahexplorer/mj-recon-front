import { ArrowUpRight } from "lucide-react";
import Link from "next/link";

import { Skeleton } from "@/components/ui/misc";
import { ResultBadge } from "@/features/recon/components/recon-table";
import { RESULT } from "@/features/recon/types";
import { formatRange } from "@/lib/dates";
import { getReconPulse } from "../queries";
import { SegmentBar, Swatch } from "./segment-bar";

const shell = "glass shrink-0 rounded-[22px] p-4";
const heading = "text-[15px] font-semibold tracking-[-0.015em] text-ink";

/**
 * Where the reconciliation stands, in one glance: the number of rows someone has to look at, how
 * the whole listing splits, and the way in. Same run as the Reconciliation page.
 */
export async function PulseCard() {
  const pulse = await getReconPulse();

  if (!pulse) {
    return (
      <section className={shell} aria-label="Reconciliation">
        <h2 className={heading}>Reconciliation</h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-ink-3">
          No DO listing yet. Drop CS&apos;s Issue DO Listing into the chat and MJ AI will check every treatment against it.
        </p>
        <Link
          href="/recon"
          className="mt-3 inline-flex items-center gap-1 text-[13px] font-medium text-ink-2 hover:text-ink"
        >
          Open the reconciliation
          <ArrowUpRight className="size-3.5" />
        </Link>
      </section>
    );
  }

  const { counts, from, to } = pulse;
  const href = `/recon?from=${from}&to=${to}`;
  return (
    <section className={shell} aria-label="Reconciliation">
      <header className="flex items-baseline gap-2">
        <h2 className={heading}>Reconciliation</h2>
        <span className="tnum text-[12.5px] text-ink-3">{formatRange(from, to)}</span>
      </header>

      <p className="mt-4 flex items-end gap-3">
        <span className="text-[58px] font-semibold leading-[0.82] tracking-[-0.05em] text-ink">{counts.toCheck}</span>
        <span className="pb-0.5 text-[13.5px] leading-snug text-ink-2">
          rows to check
          <br />
          <span className="text-ink-3">in the latest DO listing</span>
        </span>
      </p>

      <SegmentBar
        className="mt-4"
        parts={[
          { label: "To check", value: counts.toCheck, tone: "danger" },
          { label: "Not checked", value: counts.notChecked, tone: "neutral" },
          { label: "Tally OK", value: counts.tally, tone: "ok" },
        ]}
      />

      <ul className="mt-3.5 flex flex-col gap-2 text-[13px] text-ink-2">
        <li className="flex items-center gap-2">
          <Swatch tone="danger" />
          To check
          <span className="tnum ml-auto font-medium text-ink">{counts.toCheck}</span>
        </li>
        <li className="-mt-0.5 flex flex-wrap gap-1.5 pl-[18px]">
          <ResultBadge result={RESULT.NO_DO} count={counts.noDo} />
          <ResultBadge result={RESULT.NOT_TALLY} count={counts.notTally} />
          <ResultBadge result={RESULT.DO_ONLY} count={counts.doOnly} />
        </li>
        <li className="flex items-center gap-2">
          <Swatch tone="neutral" />
          Not checked
          <span className="tnum ml-auto font-medium text-ink">{counts.notChecked}</span>
        </li>
        <li className="flex items-center gap-2">
          <Swatch tone="ok" />
          Tally OK
          <span className="tnum ml-auto font-medium text-ink">{counts.tally}</span>
        </li>
      </ul>

      <Link
        href={href}
        className="mt-4 flex h-10 items-center justify-center gap-1.5 rounded-xl bg-ink text-[13.5px] font-medium text-white shadow-[inset_0_1px_0_oklch(1_0_0/0.14),0_6px_14px_-6px_oklch(0.2_0.03_280/0.5)] transition-colors hover:bg-ink/88"
      >
        {counts.toCheck > 0 ? `Review the ${counts.toCheck} rows` : "Open the reconciliation"}
        <ArrowUpRight className="size-4" />
      </Link>
    </section>
  );
}

export function PulseSkeleton() {
  return (
    <section className={shell} aria-busy="true" aria-label="Loading the reconciliation">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="mt-5 h-12 w-28" />
      <Skeleton className="mt-4 h-2 w-full rounded-full" />
      <Skeleton className="mt-4 h-4 w-full" />
      <Skeleton className="mt-2.5 h-4 w-4/5" />
      <Skeleton className="mt-4 h-10 w-full rounded-xl" />
    </section>
  );
}

/** The same fact as one sentence, for the line under the greeting. */
export async function PulseLine() {
  const pulse = await getReconPulse();
  if (!pulse) return <>Upload the DO listing and I will check every treatment against it.</>;
  if (pulse.counts.toCheck === 0) return <>The latest DO listing tallies with the appointments.</>;
  return (
    <>
      <strong className="font-semibold text-ink">{pulse.counts.toCheck} rows</strong> from the latest DO listing still need
      checking.
    </>
  );
}

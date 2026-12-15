"use client";

import { ChevronRight, FileUp, KeyRound, LogOut, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { NAV_ADMIN, NAV_MAIN } from "@/components/shell/nav";
import { Avatar } from "@/components/ui/misc";
import { signOutAction } from "@/features/auth/actions";
import { can, ROLE_LABEL } from "@/features/auth/permissions";
import { useImport } from "@/features/imports/import-context";
import { useApp } from "@/features/reference/context";
import { ChangePasswordDialog } from "@/features/team/components/change-password-dialog";
import { ViewToggle } from "@/features/view/components/view-toggle";
import { APP_NAME } from "@/lib/env";
import { cn } from "@/lib/utils";

/** Tabs already cover these on a phone. */
const HAS_TAB = new Set(["/", "/schedule", "/recon"]);

function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section>
      {title ? <h2 className="px-1.5 pb-1.5 text-[11.5px] font-medium uppercase tracking-[0.08em] text-ink-3">{title}</h2> : null}
      <div className="glass divide-y divide-line/70 overflow-hidden rounded-[22px]">{children}</div>
    </section>
  );
}

const rowClass = "flex w-full items-center gap-3 px-3.5 py-3 text-left active:bg-ink/[0.04]";

function RowInner({
  icon: Icon,
  label,
  hint,
  tone,
  chevron = true,
}: {
  icon: LucideIcon;
  label: string;
  hint?: string;
  tone?: "danger";
  chevron?: boolean;
}) {
  return (
    <>
      <span
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-xl",
          tone === "danger" ? "bg-danger-soft text-danger-ink" : "bg-ink/[0.05] text-ink-2",
        )}
      >
        <Icon className="size-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block text-[15px] font-medium", tone === "danger" ? "text-danger-ink" : "text-ink")}>{label}</span>
        {hint ? <span className="block truncate text-[12.5px] text-ink-3">{hint}</span> : null}
      </span>
      {chevron ? <ChevronRight className="size-4 shrink-0 text-ink-4" /> : null}
    </>
  );
}

/** Everything that is not a tab: the other pages, importing a file, the view switch, the account. */
export function MoreView() {
  const { user } = useApp();
  const importer = useImport();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const pages = [...NAV_MAIN, ...NAV_ADMIN].filter((i) => !HAS_TAB.has(i.href) && can(user, i.perm));
  const canImport = can(user, "import_appt") || can(user, "upload_do") || can(user, "admin");

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-2">
      <ChangePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} />
      <h1 className="title text-[32px] text-ink">More</h1>

      <div className="mt-4 flex flex-col gap-5">
        <div className="glass flex items-center gap-3 rounded-[22px] p-3.5">
          <Avatar name={user.name} className="size-12 text-[14px]" />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-[16px] font-semibold tracking-[-0.015em] text-ink">{user.name}</p>
            <p className="mt-0.5 truncate text-[13px] text-ink-3">
              {ROLE_LABEL[user.role]} · {user.email}
            </p>
          </div>
        </div>

        <Group>
          {pages.map((item) => (
            <Link key={item.href} href={item.href} className={rowClass}>
              <RowInner icon={item.icon} label={item.label} hint={item.description} />
            </Link>
          ))}
          {canImport ? (
            <button type="button" onClick={() => importer.open()} className={rowClass}>
              <RowInner icon={FileUp} label="Import a file" hint="DO listing, appointment sheet or treatment list" />
            </button>
          ) : null}
        </Group>

        <section>
          <h2 className="px-1.5 pb-1.5 text-[11.5px] font-medium uppercase tracking-[0.08em] text-ink-3">View</h2>
          <div className="glass flex flex-col gap-2.5 rounded-[22px] p-3.5">
            <ViewToggle />
            <p className="px-0.5 text-[12.5px] leading-snug text-ink-3">
              Desktop view shows the full workspace with the boards and the recon table. Your choice is remembered on this
              device.
            </p>
          </div>
        </section>

        <Group>
          <button type="button" onClick={() => setPasswordOpen(true)} className={rowClass}>
            <RowInner icon={KeyRound} label="Change password" />
          </button>
          <button type="button" onClick={() => void signOutAction()} className={rowClass}>
            <RowInner icon={LogOut} label="Sign out" tone="danger" chevron={false} />
          </button>
        </Group>

        <p className="px-1.5 text-center text-[12px] leading-relaxed text-ink-4">
          {APP_NAME}. Staff only. Patient details are masked and every change is logged.
        </p>
      </div>
    </div>
  );
}

"use client";

import { ChevronsUpDown, FileUp, KeyRound, LogOut } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { Brand } from "@/components/brand";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/menu";
import { Avatar, Kbd, Orb } from "@/components/ui/misc";
import { useAgent } from "@/features/agent/context";
import { signOutAction } from "@/features/auth/actions";
import { can, ROLE_LABEL } from "@/features/auth/permissions";
import { useImport } from "@/features/imports/import-context";
import { useApp } from "@/features/reference/context";
import { ChangePasswordDialog } from "@/features/team/components/change-password-dialog";
import { ViewToggle } from "@/features/view/components/view-toggle";
import { APP_NAME } from "@/lib/env";
import { cn } from "@/lib/utils";
import { isActivePath, NAV_ADMIN, NAV_MAIN, type NavItem } from "./nav";

const row = "group relative flex h-9 items-center gap-2.5 rounded-xl px-2.5 text-[13.5px] transition-colors duration-200";

function NavLink({ item }: { item: NavItem }) {
  const pathname = usePathname();
  const active = isActivePath(pathname, item.href);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(row, active ? "font-medium text-ink" : "text-ink-2 hover:text-ink")}
    >
      {active ? (
        // One highlight that glides between entries.
        <motion.span
          layoutId="nav-active"
          className="absolute inset-0 rounded-xl bg-surface shadow-[0_0_0_1px_oklch(0.25_0.04_280/0.06),var(--shadow-sm)]"
          transition={{ type: "spring", stiffness: 520, damping: 42 }}
        />
      ) : (
        <span className="absolute inset-0 rounded-xl bg-ink/[0.045] opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
      )}
      <Icon className={cn("relative size-[17px] shrink-0", active ? "text-ink" : "text-ink-3 group-hover:text-ink-2")} />
      <span className="relative truncate">{item.label}</span>
    </Link>
  );
}

/** The way to MJ AI from every page. */
function AskButton() {
  const agent = useAgent();
  return (
    <button
      type="button"
      onClick={() => agent.summon()}
      className="ai-frame group flex h-11 w-full items-center gap-2.5 rounded-2xl bg-surface/85 pl-2.5 pr-2.5 text-left shadow-md backdrop-blur transition-shadow duration-300 [--ai-frame-opacity:0.6] hover:shadow-glow hover:[--ai-frame-opacity:1]"
    >
      <Orb size={22} thinking={agent.busy} />
      <span className="flex-1 truncate text-[13.5px] font-medium text-ink">Ask MJ AI</span>
      <Kbd>Ctrl K</Kbd>
    </button>
  );
}

function UserMenu() {
  const { user } = useApp();
  const [passwordOpen, setPasswordOpen] = useState(false);
  return (
    <>
      <ChangePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex w-full items-center gap-2.5 rounded-xl p-1.5 text-left transition-colors hover:bg-ink/[0.045] data-[state=open]:bg-ink/[0.045]"
          >
            <Avatar name={user.name} />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-[13.5px] font-medium text-ink">{user.name}</span>
              <span className="block truncate text-[12px] text-ink-3">{ROLE_LABEL[user.role]}</span>
            </span>
            <ChevronsUpDown className="size-3.5 shrink-0 text-ink-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" className="w-60">
          <DropdownMenuLabel className="normal-case tracking-normal">
            <span className="block truncate text-[12.5px] font-normal text-ink-3">{user.email}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setPasswordOpen(true)}>
            <KeyRound />
            Change password
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void signOutAction()}>
            <LogOut />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

/** Desktop navigation. It sits directly on the canvas; the page floats beside it. */
export function Sidebar() {
  const { user } = useApp();
  const importer = useImport();
  const main = NAV_MAIN.filter((i) => can(user, i.perm));
  const admin = NAV_ADMIN.filter((i) => can(user, i.perm));
  const canImport = can(user, "import_appt") || can(user, "upload_do") || can(user, "admin");

  return (
    <aside className="flex w-[248px] shrink-0 flex-col gap-4 px-3 pb-3 pt-4">
      <Link href="/" className="mx-1.5 self-start rounded-lg" aria-label={`${APP_NAME} home`}>
        <Brand />
      </Link>
      <AskButton />
      <nav className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto" aria-label="Main">
        <div className="flex flex-col gap-0.5">
          {main.map((item) => (
            <NavLink key={item.href} item={item} />
          ))}
          {canImport ? (
            <button type="button" onClick={() => importer.open()} className={cn(row, "text-left text-ink-2 hover:text-ink")}>
              <span className="absolute inset-0 rounded-xl bg-ink/[0.045] opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
              <FileUp className="relative size-[17px] shrink-0 text-ink-3 group-hover:text-ink-2" />
              <span className="relative truncate">Import a file</span>
            </button>
          ) : null}
        </div>
        {admin.length ? (
          <div className="flex flex-col gap-0.5">
            <p className="px-2.5 pb-1 text-[11px] font-medium uppercase tracking-[0.08em] text-ink-4">Workspace</p>
            {admin.map((item) => (
              <NavLink key={item.href} item={item} />
            ))}
          </div>
        ) : null}
      </nav>
      <div className="flex flex-col gap-2">
        <ViewToggle />
        <UserMenu />
      </div>
    </aside>
  );
}

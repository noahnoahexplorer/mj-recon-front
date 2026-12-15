import {
  BookOpenText,
  CalendarDays,
  History,
  House,
  ListFilter,
  Scale,
  Settings2,
  Users,
  type LucideIcon,
} from "lucide-react";

import type { Perm } from "@/features/auth/permissions";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Permission needed to see this entry. */
  perm: Perm;
  description: string;
};

export const NAV_MAIN: NavItem[] = [
  { href: "/", label: "Home", icon: House, perm: "view", description: "MJ AI and today at a glance" },
  { href: "/schedule", label: "Schedule", icon: CalendarDays, perm: "view", description: "Day and week boards" },
  {
    href: "/appointments",
    label: "Appointments",
    icon: ListFilter,
    perm: "view",
    description: "Search, filter and export",
  },
  { href: "/recon", label: "Reconciliation", icon: Scale, perm: "view", description: "Appointments vs DO listing" },
  { href: "/catalog", label: "Catalog", icon: BookOpenText, perm: "view", description: "Treatments and aliases" },
];

export const NAV_ADMIN: NavItem[] = [
  { href: "/team", label: "Team", icon: Users, perm: "admin", description: "Staff accounts and roles" },
  { href: "/activity", label: "Activity", icon: History, perm: "view", description: "Who changed what" },
  { href: "/settings", label: "Settings", icon: Settings2, perm: "admin", description: "Doctors and recon rules" },
];

/** Whether a nav entry is the current page (the home entry only on "/" itself). */
export function isActivePath(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Roles and what they may do. This mirrors `app_private.has_perm` in the database, which is the
 * real gate; the copy here only decides what the UI offers.
 */

export const ROLES = ["admin", "mj", "cs", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export type Perm = "view" | "key" | "status" | "import_appt" | "upload_do" | "resolve" | "admin";

const PERMS: Record<Role, readonly Perm[]> = {
  admin: ["view", "key", "status", "import_appt", "upload_do", "resolve", "admin"],
  mj: ["view", "key", "status", "import_appt"],
  cs: ["view", "status", "upload_do", "resolve"],
  viewer: ["view"],
};

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Admin",
  mj: "MJ staff",
  cs: "CS",
  viewer: "Viewer",
};

export const ROLE_DESCRIPTION: Record<Role, string> = {
  admin: "Everything, plus staff accounts, catalog and settings",
  mj: "Key in and manage appointments, import the appointment sheet",
  cs: "Upload the DO listing, run the recon, record DO numbers and decisions",
  viewer: "Read only",
};

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  role: Role;
};

export function can(user: Pick<SessionUser, "role"> | null | undefined, perm: Perm): boolean {
  return !!user && PERMS[user.role].includes(perm);
}

/** A remark on a booking: anyone who may change its status or key bookings in (MJ, CS, admin). */
export function canSetRemarks(user: Pick<SessionUser, "role"> | null | undefined): boolean {
  return can(user, "status") || can(user, "key");
}

/** CS records the DO number on an appointment; MJ and admin may too. */
export function canSetDocRefs(user: Pick<SessionUser, "role"> | null | undefined): boolean {
  return can(user, "resolve") || can(user, "key");
}

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

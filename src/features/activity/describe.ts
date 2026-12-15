import { formatDayShort, formatTime } from "@/lib/dates";

type Detail = Record<string, unknown>;

const STATUS_LABEL: Record<string, string> = {
  scheduled: "Scheduled",
  done: "Done",
  no_show: "No-show",
  cancelled: "Cancelled",
  postponed: "Postponed",
};

const RESOLUTION_LABEL: Record<string, string> = {
  do_issued: "DO issued now",
  not_done: "Treatment not done",
  foc: "FOC approved (no DO)",
  other_outlet: "Billed at other outlet",
  duplicate: "Duplicate entry",
  no_do_needed: "No DO needed",
  manual_match: "Matched manually",
  reject_match: "Not a match",
  acknowledged: "Acknowledged",
  other: "Other",
};

function obj(value: unknown): Detail {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Detail) : {};
}

function str(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
}

function list(value: unknown): string[] {
  return Array.isArray(value) ? value.map(str).filter(Boolean) : [];
}

/** "9 Dec 2:30 pm · Dr Tong" for a brief appointment snapshot stored in the audit log. */
function brief(d: Detail): string {
  const date = str(d.date);
  const parts = [
    str(d.customer),
    [date ? formatDayShort(date) : "", formatTime(str(d.time))].filter(Boolean).join(" "),
    str(d.doctor),
  ].filter(Boolean);
  return parts.join(" · ");
}

/** What changed between two snapshots, as short "field: old → new" phrases. */
function changes(before: Detail, after: Detail): string[] {
  const out: string[] = [];
  const pair = (label: string, a: string, b: string) => {
    if (a !== b) out.push(`${label} ${a || "none"} → ${b || "none"}`);
  };
  pair("name", str(before.customer), str(after.customer));
  pair(
    "date",
    str(before.date) ? formatDayShort(str(before.date)) : "",
    str(after.date) ? formatDayShort(str(after.date)) : "",
  );
  pair("time", formatTime(str(before.time)), formatTime(str(after.time)));
  pair("until", formatTime(str(before.until)), formatTime(str(after.until)));
  pair("doctor", str(before.doctor), str(after.doctor));
  pair("room", str(before.room), str(after.room));
  pair("status", STATUS_LABEL[str(before.status)] ?? str(before.status), STATUS_LABEL[str(after.status)] ?? str(after.status));
  pair("treatments", list(before.items).join(", "), list(after.items).join(", "));
  return out;
}

export type AuditText = { title: string; detail?: string };

/** A plain-language line for one audit entry. Unknown actions fall back to the raw action name. */
export function describeAudit(action: string, rawDetail: unknown): AuditText {
  const d = obj(rawDetail);
  switch (action) {
    case "appointment_create":
      return { title: "Appointment created", detail: brief(d) || undefined };
    case "appointment_update": {
      const diff = changes(obj(d.before), obj(d.after));
      return { title: "Appointment edited", detail: diff.length ? diff.join(" · ") : "Details updated" };
    }
    case "appointment_status":
      return {
        title: `Status: ${STATUS_LABEL[str(d.from)] ?? str(d.from)} → ${STATUS_LABEL[str(d.to)] ?? str(d.to)}`,
      };
    case "appointment_delete":
      return { title: "Appointment deleted", detail: brief(d) || undefined };
    case "appointment_restore":
      return { title: "Appointment restored", detail: brief(d) || undefined };
    case "appointment_doc_refs": {
      const from = list(d.from).join(", ") || "none";
      const to = list(d.to).join(", ") || "none";
      return { title: "DO number updated", detail: `${from} → ${to}` };
    }
    case "appointment_import":
      return {
        title: "Appointment sheet imported",
        detail: `${str(d.inserted) || 0} new · ${str(d.updated) || 0} updated · ${str(d.removed) || 0} removed${
          str(d.total) ? ` · ${str(d.total)} in the file` : ""
        }`,
      };
    case "do_upload":
      return {
        title: "DO listing uploaded",
        detail: `${str(d.file)} · ${str(d.lines)} lines · ${str(d.inserted) || 0} new · ${str(d.updated) || 0} changed · ${
          str(d.removed) || 0
        } removed`,
      };
    case "resolve_item":
      return {
        title: `Recon decision: ${RESOLUTION_LABEL[str(d.resolution)] ?? str(d.resolution)}`,
        detail: [str(d.treatment), str(d.note)].filter(Boolean).join(" · ") || undefined,
      };
    case "resolve_do_line":
      return {
        title: `DO line decision: ${RESOLUTION_LABEL[str(d.resolution)] ?? str(d.resolution)}`,
        detail: str(d.note) || undefined,
      };
    case "resolution_clear":
      return { title: "Recon decision undone", detail: str(d.treatment) || undefined };
    case "nric_reveal":
      return { title: "Viewed the full NRIC" };
    case "treatment_upsert":
      return { title: "Treatment saved", detail: str(d.name) || undefined };
    case "alias_add":
      return { title: "Alias added", detail: str(d.code) ? `→ ${str(d.code)}` : undefined };
    case "catalog_import":
      return {
        title: "Treatment master imported",
        detail: `${str(d.added) || 0} added · ${str(d.updated) || 0} updated · ${str(d.aliases) || 0} aliases`,
      };
    case "appointment_remarks":
      return { title: str(d.to) ? "Remark saved" : "Remark removed", detail: str(d.to) || str(d.from) || undefined };
    case "appointment_room":
      return { title: "Room changed", detail: `${str(d.from) || "no room"} → ${str(d.to) || "no room"}${d.with ? " · joined a group" : ""}` };
    case "appointment_group":
      return { title: d.left ? "Left its group (comes alone)" : "Joined a group (comes together)" };
    case "doctor_upsert":
      return { title: "Doctor list changed", detail: str(d.name) || undefined };
    case "room_upsert":
      return {
        title: "Room list changed",
        detail: [str(d.name), d.pax ? `${str(d.pax)} pax` : "", d.active === false ? "switched off" : ""].filter(Boolean).join(" · ") || undefined,
      };
    case "room_delete":
      return { title: "Room deleted", detail: str(d.name) || undefined };
    case "settings_update":
      return "one_group" in d
        ? { title: "Room rules changed", detail: `${d.one_group ? "one group per room" : "rooms can be shared"} · ${str(d.default_minutes)} min when no end time` }
        : { title: "Recon rules changed" };
    case "user_add":
      return { title: "Staff account added", detail: [str(d.name), str(d.role)].filter(Boolean).join(" · ") };
    case "user_update":
      return { title: "Staff account changed", detail: [str(d.name), str(d.role)].filter(Boolean).join(" · ") };
    case "password_reset":
      return { title: "Password reset" };
    case "admin_claimed":
      return { title: "First admin account created" };
    default:
      return { title: action.replaceAll("_", " ") };
  }
}

export const VIA_LABEL: Record<string, string> = {
  human: "Staff",
  ai: "MJ AI",
  import: "Import",
  system: "System",
};

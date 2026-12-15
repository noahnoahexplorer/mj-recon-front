/**
 * What CS can decide about a recon row. Same choices as the Telegram bot's review buttons, per
 * engine status. A decision is stored (audited) and applied to every later run, so a resolved row
 * does not come back.
 */

export type Decision = {
  id: "do_issued" | "not_done" | "foc" | "other_outlet" | "duplicate" | "no_do_needed" | "manual_match" | "reject_match";
  label: string;
  hint: string;
  /** Primary = the usual outcome for this kind of row. */
  primary?: boolean;
};

const D: Record<Decision["id"], Decision> = {
  do_issued: { id: "do_issued", label: "DO issued now", hint: "CS has issued the DO. Add the DO number if you have it." },
  not_done: { id: "not_done", label: "Not done / no-show", hint: "The visit did not happen. Marks the appointment no-show." },
  foc: { id: "foc", label: "FOC approved", hint: "Free of charge with approval: no DO expected." },
  other_outlet: { id: "other_outlet", label: "Other outlet", hint: "Billed at another outlet or entity." },
  duplicate: { id: "duplicate", label: "Duplicate entry", hint: "The same visit is keyed twice (e.g. a rescheduled entry left behind)." },
  no_do_needed: { id: "no_do_needed", label: "No DO needed", hint: "This treatment does not need a DO." },
  manual_match: { id: "manual_match", label: "Same customer: correct", hint: "The DO line shown belongs to this appointment." },
  reject_match: { id: "reject_match", label: "Not a match", hint: "The DO line shown belongs to someone else." },
};

export function decisionsFor(status: string, hasLine: boolean): Decision[] {
  switch (status) {
    case "SUGGESTED":
    case "MATCHED_FUZZY":
    case "MATCHED_SUBST":
      return hasLine ? [{ ...D.manual_match, primary: true }, D.reject_match] : [D.no_do_needed];
    case "POSSIBLE_DUP":
      return [{ ...D.duplicate, primary: true }, D.do_issued, D.not_done];
    case "STAFF_NO_DO":
    case "FOC_NO_DO":
      return [{ ...D.foc, primary: true }, D.do_issued, D.not_done];
    case "UNKNOWN_TREATMENT":
      return [D.no_do_needed, D.not_done];
    case "MISSING_DO":
    case "PENDING_DO":
      return [{ ...D.do_issued, primary: true }, D.not_done, D.foc, D.other_outlet, D.duplicate, D.no_do_needed];
    default:
      return [D.no_do_needed];
  }
}

export const RESOLUTION_LABEL: Record<string, string> = {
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

import type { Appointment, ApptDraft, ApptStatus } from "@/features/appointments/types";
import type { IsoDate } from "@/lib/dates";

/** "Alice Tan no show today": the appointments the message may refer to, for staff to confirm. */
export type StatusProposal = {
  status: ApptStatus;
  /** What the message said ("Alice Tan", "#123"). */
  query: string;
  candidates: Appointment[];
};

/** "Move Alice Tan to 3pm tomorrow": a change to an existing appointment, for staff to confirm. */
export type EditProposal = {
  /** What the message said ("Alice Tan", "#123"). */
  query: string;
  /** The requested change in plain words. */
  change: string;
  candidates: Appointment[];
  /** With exactly one candidate, the change already applied to a copy of it, ready to review. */
  proposed: ApptDraft | null;
};

/** What came back from reading one message. */
export type IntakeResult =
  | { kind: "drafts"; drafts: ApptDraft[] }
  | { kind: "status"; proposals: StatusProposal[] }
  | { kind: "edits"; proposals: EditProposal[] }
  | { kind: "question"; question: string }
  | { kind: "reply"; text: string };

/** An appointment in the few fields a list in the chat needs. */
export type MiniAppt = {
  id: number;
  date: IsoDate;
  time: string | null;
  customer: string;
  doctor: string | null;
  status: ApptStatus;
  treatments: string[];
};

export type ReconCounts = { noDo: number; notTally: number; doOnly: number; tally: number; notChecked: number };

/** Data the assistant looked at, shown under its answer as something to tap, not just to read. */
export type AgentCard =
  | { kind: "appointments"; label: string; from: IsoDate | null; to: IsoDate | null; total: number; items: MiniAppt[] }
  | { kind: "recon"; from: IsoDate; to: IsoDate; counts: ReconCounts }
  /** The rooms of one day: opens the room board. `free` is set when the question named a time. */
  | { kind: "rooms"; date: IsoDate; at: string | null; rooms: number; free: number | null; problems: number; unassigned: number };

export type AskEvent =
  | { type: "status"; text: string }
  | { type: "delta"; text: string }
  /** Discard the text streamed so far (it preceded a tool call and was not the answer). */
  | { type: "reset" }
  | { type: "card"; card: AgentCard }
  | { type: "done" }
  | { type: "error"; text: string };

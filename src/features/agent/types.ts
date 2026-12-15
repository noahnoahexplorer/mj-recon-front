import type { ApptDraft, ApptStatus } from "@/features/appointments/types";
import type { ImportResult } from "@/features/imports/types";
import type { AgentCard, EditProposal, StatusProposal } from "@/features/intake/types";
import type { IsoDate } from "@/lib/dates";

/** What the person sent: text, or a file dropped into the chat. */
export type UserMessage = { id: string; role: "user"; text: string; file?: string };

/** MJ AI is busy; replaced by the result when it arrives. */
export type WorkingMessage = { id: string; role: "agent"; kind: "working"; label: string };

/** Plain words from MJ AI: a reply, or an answer that streams in with the data it looked at. */
export type TextMessage = {
  id: string;
  role: "agent";
  kind: "text";
  text: string;
  /** What it is doing right now ("Looking at appointments, 1 – 7 Dec…"). */
  note: string;
  done: boolean;
  cards: AgentCard[];
  /** An answer drawn from the data (shows where it came from). */
  answered: boolean;
  error?: boolean;
  /** The message to send again when this one failed. */
  retry?: string;
};

/** Appointments MJ AI read from a message. Nothing is saved until the person confirms. */
export type DraftsMessage = {
  id: string;
  role: "agent";
  kind: "drafts";
  drafts: ApptDraft[];
  state: "open" | "saving" | "saved" | "discarded" | "replaced";
  saved?: { ids: number[]; dates: IsoDate[] };
};

/**
 * Proposals to confirm. What was confirmed is kept on the message, not in the card, so it stays
 * confirmed when the conversation moves (home to dock, desktop to mobile).
 */
export type StatusMessage = {
  id: string;
  role: "agent";
  kind: "status";
  proposals: StatusProposal[];
  /** Appointment id -> the status that was set. */
  applied: Record<number, ApptStatus>;
};
export type EditsMessage = {
  id: string;
  role: "agent";
  kind: "edits";
  proposals: EditProposal[];
  /** Positions of the proposals that were applied. */
  applied: number[];
};
export type ImportMessage = { id: string; role: "agent"; kind: "import"; result: ImportResult };

export type AgentMessage =
  | UserMessage
  | WorkingMessage
  | TextMessage
  | DraftsMessage
  | StatusMessage
  | EditsMessage
  | ImportMessage;

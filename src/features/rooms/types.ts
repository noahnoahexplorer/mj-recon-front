/** A room a booking can be put in. The list is configured in Settings; nothing about it is hardcoded. */
export type Room = {
  id: number;
  name: string;
  /** How many people the room takes at once. Null = no limit set. */
  pax: number | null;
  note: string;
  sortOrder: number;
  active: boolean;
};

export type RoomRules = {
  /** A room takes one group at a time (people who come together are one group). */
  oneGroup: boolean;
  /** How long a booking holds its room when it has no end time, in minutes. */
  defaultMinutes: number;
};

export const DEFAULT_ROOM_RULES: RoomRules = { oneGroup: true, defaultMinutes: 60 };

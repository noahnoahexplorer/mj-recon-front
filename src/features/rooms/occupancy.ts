/**
 * Who is in which room, when. Pure functions shared by the room board, the room picker and MJ AI's
 * room tool, so all three always agree. The database applies the same two rules when a booking is
 * saved (`app_private.check_room`): one group per room at a time, and no more people than the pax.
 */
import { isInactive } from "@/features/appointments/status";
import type { Appointment } from "@/features/appointments/types";
import { formatTime } from "@/lib/dates";
import type { Room, RoomRules } from "./types";

/** The fields of a booking the room logic reads. */
export type Booking = Pick<
  Appointment,
  "id" | "customerName" | "timeStart" | "timeEnd" | "roomId" | "room" | "groupId" | "status"
>;

const DAY = 24 * 60;

/** "13:30" -> 810. Null for a missing or malformed time. */
export function toMinutes(hhmm: string | null | undefined): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** 810 -> "13:30" */
export function toClock(minutes: number): string {
  const m = Math.max(0, Math.min(DAY - 1, Math.round(minutes)));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** 810 -> "1:30 pm" */
export const formatMinutes = (minutes: number) => formatTime(toClock(minutes));

/** "1:00 – 2:30 pm" (the am/pm is written once when both ends share it). */
export function formatSpan(start: number, end: number): string {
  const a = formatMinutes(start);
  const b = formatMinutes(end);
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} – ${b}` : `${a} – ${b}`;
}

export type Slot = {
  start: number;
  end: number;
  /** No end time on the booking: the usual length from the room rules was used. */
  endAssumed: boolean;
};

/** When a booking holds its room. Null when it has no start time (it cannot be placed in time). */
export function slotOf(a: Pick<Booking, "timeStart" | "timeEnd">, rules: RoomRules): Slot | null {
  const start = toMinutes(a.timeStart);
  if (start === null) return null;
  const end = toMinutes(a.timeEnd);
  if (end !== null && end > start) return { start, end, endAssumed: false };
  return { start, end: Math.min(start + rules.defaultMinutes, DAY), endAssumed: true };
}

const overlaps = (a: Slot, b: Slot) => a.start < b.end && b.start < a.end;

/** A booking that takes up a room: it happened or is going to. */
export const occupies = (a: Pick<Booking, "status">) => !isInactive(a.status);

/* ------------------------------------------------------------------ the day, room by room */

export type RoomBlock<T extends Booking = Booking> = {
  key: string;
  start: number;
  end: number;
  endAssumed: boolean;
  /** One booking, or the bookings of one group that are in the room together. */
  appts: T[];
  /** Overlaps a block of another group (only reported while the one-group rule is on). */
  clash: boolean;
  /** More people in the room during this block than its pax. */
  overPax: boolean;
  /** Line inside the lane, from 0. Blocks that overlap sit on different lines. */
  row: number;
};

export type RoomLane<T extends Booking = Booking> = {
  room: Room;
  blocks: RoomBlock<T>[];
  /** Lines the lane needs (1 unless blocks overlap). */
  rows: number;
  /** In this room, but with no start time. */
  untimed: T[];
  clash: boolean;
  overPax: boolean;
};

export type RoomDay<T extends Booking = Booking> = {
  lanes: RoomLane<T>[];
  /** Bookings with no room from the list (none chosen yet, or room text that is not in the list). */
  unassigned: T[];
  /** First and last minute the board should show. */
  start: number;
  end: number;
};

const BOARD_START = 9 * 60;
const BOARD_END = 18 * 60;

/**
 * Lay one day out by room. Rooms that are switched off appear only when they have bookings that
 * day. Bookings that did not happen (cancelled, no-show, postponed) take up no room.
 */
export function buildRoomDay<T extends Booking>(rooms: Room[], appts: T[], rules: RoomRules): RoomDay<T> {
  const live = appts.filter(occupies);
  const known = new Set(rooms.map((r) => r.id));
  const lanes: RoomLane<T>[] = [];
  let first = BOARD_START;
  let last = BOARD_END;

  for (const room of [...rooms].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)) {
    const mine = live.filter((a) => a.roomId === room.id);
    if (!room.active && mine.length === 0) continue;

    const timed = mine
      .map((a) => ({ a, slot: slotOf(a, rules) }))
      .filter((x): x is { a: T; slot: Slot } => x.slot !== null)
      .sort((x, y) => x.slot.start - y.slot.start || x.a.id - y.a.id);

    // People of one group who are in the room together are one block.
    const blocks: RoomBlock<T>[] = [];
    for (const { a, slot } of timed) {
      const mate = a.groupId
        ? blocks.find((b) => b.appts[0].groupId === a.groupId && overlaps(b, slot))
        : undefined;
      if (mate) {
        mate.appts.push(a);
        mate.endAssumed = mate.endAssumed && slot.endAssumed;
        mate.start = Math.min(mate.start, slot.start);
        mate.end = Math.max(mate.end, slot.end);
      } else {
        blocks.push({ key: `b${a.id}`, ...slot, appts: [a], clash: false, overPax: false, row: 0 });
      }
    }

    const rowEnds: number[] = [];
    for (const b of blocks) {
      first = Math.min(first, b.start);
      last = Math.max(last, b.end);
      const others = blocks.filter((o) => o !== b && overlaps(o, b));
      b.clash = rules.oneGroup && others.length > 0;
      const people = b.appts.length + others.reduce((n, o) => n + o.appts.length, 0);
      b.overPax = room.pax !== null && people > room.pax;
      let row = rowEnds.findIndex((end) => end <= b.start);
      if (row < 0) row = rowEnds.length;
      rowEnds[row] = b.end;
      b.row = row;
    }

    lanes.push({
      room,
      blocks,
      rows: Math.max(1, rowEnds.length),
      untimed: mine.filter((a) => toMinutes(a.timeStart) === null),
      clash: blocks.some((b) => b.clash),
      overPax: blocks.some((b) => b.overPax),
    });
  }

  return {
    lanes,
    unassigned: live.filter((a) => a.roomId === null || !known.has(a.roomId)),
    start: Math.floor(first / 60) * 60,
    end: Math.min(DAY, Math.ceil(last / 60) * 60),
  };
}

/**
 * Stretch a day's hours so that "now" is on them: on today's schedule the Now line is always in
 * view, also before the first booking and after the last one.
 */
export function rangeWithNow(start: number, end: number, now: number | null): { start: number; end: number } {
  if (now === null) return { start, end };
  const hour = Math.floor(now / 60) * 60;
  return { start: Math.min(start, hour), end: Math.max(end, Math.min(DAY, hour + 60)) };
}

export type RoomNow<T extends Booking = Booking> =
  | { state: "busy"; until: number; block: RoomBlock<T> }
  | { state: "free"; until: number | null };

/** Is the room in use at this minute, and until when does that hold? */
export function roomNow<T extends Booking>(lane: RoomLane<T>, minute: number): RoomNow<T> {
  const current = lane.blocks.filter((b) => b.start <= minute && minute < b.end);
  if (current.length) {
    const block = current.reduce((a, b) => (b.end > a.end ? b : a));
    return { state: "busy", until: block.end, block };
  }
  const next = lane.blocks.filter((b) => b.start > minute).sort((a, b) => a.start - b.start)[0];
  return { state: "free", until: next ? next.start : null };
}

/* ------------------------------------------------------------------ choosing a room for a booking */

export type RoomChoice<T extends Booking = Booking> = {
  room: Room;
  /**
   * free:    can be chosen
   * taken:   another group is in it at that time
   * small:   the people who would be in it do not fit its pax
   * unknown: the booking has no time, so nothing can be checked
   */
  state: "free" | "taken" | "small" | "unknown";
  /** Bookings of another group in the way, earliest first. */
  blockers: T[];
  /**
   * With `taken`: the booking to join when the two come together (they then count as one group and
   * the pax still fits). Null when joining would not work.
   */
  joinWith: number | null;
  /** People in the room at that time if this booking goes in. */
  people: number;
  /** Every time the room is in use that day, for the day strip. */
  busy: Slot[];
  /** One line saying why, in words staff use. */
  hint: string;
};

/**
 * For one booking: what each room looks like at its time. `me.id` is left out of the count, so an
 * existing booking does not block itself.
 */
export function roomChoices<T extends Booking>(
  rooms: Room[],
  dayAppts: T[],
  me: { id?: number | null; timeStart: string | null; timeEnd: string | null; groupId: string | null; roomId?: number | null },
  rules: RoomRules,
): RoomChoice<T>[] {
  const mine = slotOf(me, rules);
  const out: RoomChoice<T>[] = [];

  for (const room of [...rooms].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)) {
    if (!room.active && room.id !== me.roomId) continue;
    const others = dayAppts
      .filter((a) => a.roomId === room.id && a.id !== me.id && occupies(a))
      .map((a) => ({ a, slot: slotOf(a, rules) }))
      .filter((x): x is { a: T; slot: Slot } => x.slot !== null)
      .sort((x, y) => x.slot.start - y.slot.start || x.a.id - y.a.id);
    const busy = others.map((x) => x.slot);
    const base = { room, busy, blockers: [] as T[], joinWith: null, people: 1 };

    if (!mine) {
      out.push({ ...base, state: "unknown", hint: "Set a time to check this room" });
      continue;
    }
    const during = others.filter((x) => overlaps(x.slot, mine));
    const together = during.filter((x) => me.groupId !== null && x.a.groupId === me.groupId);
    const blockers = rules.oneGroup ? during.filter((x) => !together.includes(x)).map((x) => x.a) : [];
    const people = 1 + (rules.oneGroup ? together.length : during.length);

    if (blockers.length) {
      const span = during.filter((x) => blockers.includes(x.a));
      const oneGroup =
        blockers.length === 1 || (blockers[0].groupId !== null && blockers.every((b) => b.groupId === blockers[0].groupId));
      const fits = room.pax === null || 1 + during.length <= room.pax;
      out.push({
        ...base,
        state: "taken",
        blockers,
        joinWith: oneGroup && fits ? blockers[0].id : null,
        people: 1 + during.length,
        hint: `${who(blockers)}, ${formatSpan(
          Math.min(...span.map((x) => x.slot.start)),
          Math.max(...span.map((x) => x.slot.end)),
        )}`,
      });
    } else if (room.pax !== null && people > room.pax) {
      out.push({ ...base, state: "small", people, hint: `Takes ${room.pax} pax; this would be ${people}` });
    } else {
      const after = others.filter((x) => x.slot.start >= mine.end)[0];
      const hint = together.length
        ? `With ${who(together.map((x) => x.a))}`
        : others.length === 0
          ? "Free all day"
          : after
            ? `Free until ${formatMinutes(after.slot.start)}`
            : "Free at that time";
      out.push({ ...base, state: "free", people, hint });
    }
  }
  return out;
}

function who(list: Pick<Booking, "customerName">[]): string {
  const names = list.map((a) => a.customerName);
  return names.length <= 2 ? names.join(" + ") : `${names[0]} + ${names.length - 1} more`;
}

/** Same forgiving match the database uses: "vip3", "VIP 3" and "Vip-3" are one room. */
export const roomKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9.]+/g, "");

/**
 * Bookings about to be saved together that sit in the same room at an overlapping time. Saving
 * makes each such set one group (the database does the same), so the person is told before saving.
 */
export function sharedInBatch(
  drafts: { customerName: string; date: string | null; room: string; timeStart: string | null; timeEnd: string | null }[],
  rules: RoomRules,
): { room: string; names: string[] }[] {
  const out: { room: string; names: string[] }[] = [];
  const taken = new Set<number>();
  drafts.forEach((d, i) => {
    const slot = slotOf(d, rules);
    if (taken.has(i) || !d.date || !roomKey(d.room) || !slot) return;
    const names = [d.customerName];
    drafts.forEach((o, j) => {
      if (j <= i || taken.has(j) || o.date !== d.date || roomKey(o.room) !== roomKey(d.room)) return;
      const other = slotOf(o, rules);
      if (other && overlaps(other, slot)) {
        names.push(o.customerName);
        taken.add(j);
      }
    });
    if (names.length > 1) out.push({ room: d.room, names });
  });
  return out;
}

/* ------------------------------------------------------------------ the end of a typed time range */

/**
 * "1-2pm", "10 to 11.30am", "9:30 - 11am" -> the end as "HH:MM", given the start that was read from
 * the same text. Null when the text is not a range or the end would not be after the start.
 */
export function endFromTimeText(timeText: string | null | undefined, timeStart: string | null | undefined): string | null {
  const start = toMinutes(timeStart);
  if (start === null || !timeText) return null;
  const m = /(?:-|–|—|~|\bto\b|\buntil\b|\btill\b)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?/i.exec(timeText);
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = m[2] ? Number(m[2]) : 0;
  if (hour > 23 || minute > 59) return null;
  const suffix = m[3]?.toLowerCase();
  const candidates = suffix
    ? [(hour % 12) + (suffix === "pm" ? 12 : 0)]
    : hour >= 12
      ? [hour]
      : [hour, hour + 12];
  // "11-1pm" is 1 pm, and a bare "1-2" after a 1 pm start is 2 pm: take the first end after the start.
  for (const h of candidates) {
    const end = h * 60 + minute;
    if (end > start && end - start <= 12 * 60) return toClock(end);
  }
  return null;
}

/**
 * One day laid out the way the schedule draws it: a column per doctor list, each booking a block
 * at its time. Pure functions, shared by the timeline and the list so the two always agree.
 */
import { slotOf, toMinutes } from "@/features/rooms/occupancy";
import type { RoomRules } from "@/features/rooms/types";
import type { Appointment } from "./types";

type Booking = Pick<Appointment, "id" | "timeStart" | "timeEnd" | "listDoctor" | "doctor">;

export const NO_DOCTOR = "No doctor";

/** A block is never drawn shorter than this many minutes, so its name stays readable. */
const MIN_BLOCK = 30;
const DAY_START = 9 * 60;
const DAY_END = 18 * 60;

export type DayBlock<T extends Booking = Appointment> = {
  appt: T;
  start: number;
  /** End as drawn (at least MIN_BLOCK after the start). */
  end: number;
  /** No end time on the booking: the usual length from the room rules was used. */
  endAssumed: boolean;
  /** Bookings at the same time sit side by side: this one's place, from 0 ... */
  lane: number;
  /** ... out of this many. */
  lanes: number;
};

export type DoctorColumn<T extends Booking = Appointment> = {
  name: string;
  hue: string;
  blocks: DayBlock<T>[];
  /** Under this doctor, but with no start time: listed above the hours. */
  untimed: T[];
  /** The most bookings side by side at any moment (1 when nothing overlaps). */
  lanes: number;
  count: number;
};

export type DoctorDay<T extends Booking = Appointment> = {
  columns: DoctorColumn<T>[];
  /** First and last minute of the grid, on the hour. */
  start: number;
  end: number;
};

/** Schedule order: by time, bookings without a time last, then in the order they were made. */
export function byTime(a: Pick<Booking, "id" | "timeStart">, b: Pick<Booking, "id" | "timeStart">): number {
  return (a.timeStart ?? "99:99").localeCompare(b.timeStart ?? "99:99") || a.id - b.id;
}

/**
 * Columns follow the configured doctor order (a switched-off doctor shows only when it has
 * bookings that day); names that are not in the list, and bookings with no doctor, come last.
 */
export function layoutDoctorDay<T extends Booking>(
  appts: T[],
  doctors: { name: string; color: string; active: boolean }[],
  rules: RoomRules,
): DoctorDay<T> {
  const groups = new Map<string, T[]>();
  for (const a of appts) {
    const key = a.listDoctor || a.doctor || NO_DOCTOR;
    const list = groups.get(key);
    if (list) list.push(a);
    else groups.set(key, [a]);
  }

  let first = DAY_START;
  let last = DAY_END;

  const column = (name: string, hue: string): DoctorColumn<T> => {
    const mine = (groups.get(name) ?? []).slice().sort(byTime);
    groups.delete(name);
    const blocks: DayBlock<T>[] = [];
    for (const appt of mine) {
      const slot = slotOf(appt, rules);
      if (!slot) continue;
      blocks.push({ appt, start: slot.start, end: Math.max(slot.end, slot.start + MIN_BLOCK), endAssumed: slot.endAssumed, lane: 0, lanes: 1 });
    }

    // Bookings that overlap share the column's width. A run of overlapping bookings is one
    // cluster; inside it each booking takes the first lane that is free at its start.
    let cluster: DayBlock<T>[] = [];
    let laneEnds: number[] = [];
    let clusterEnd = -1;
    let widest = 1;
    const close = () => {
      for (const b of cluster) b.lanes = laneEnds.length;
      widest = Math.max(widest, laneEnds.length);
      cluster = [];
      laneEnds = [];
    };
    for (const b of blocks) {
      if (cluster.length && b.start >= clusterEnd) close();
      let lane = laneEnds.findIndex((end) => end <= b.start);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = b.end;
      b.lane = lane;
      cluster.push(b);
      clusterEnd = Math.max(clusterEnd, b.end);
      first = Math.min(first, b.start);
      last = Math.max(last, b.end);
    }
    if (cluster.length) close();

    return { name, hue, blocks, untimed: mine.filter((a) => toMinutes(a.timeStart) === null), lanes: widest, count: mine.length };
  };

  const columns: DoctorColumn<T>[] = [];
  for (const d of doctors) {
    if (d.active || groups.has(d.name)) columns.push(column(d.name, d.color));
  }
  for (const name of [...groups.keys()].sort((a, b) => Number(a === NO_DOCTOR) - Number(b === NO_DOCTOR) || a.localeCompare(b))) {
    columns.push(column(name, "slate"));
  }

  return { columns, start: Math.floor(first / 60) * 60, end: Math.min(24 * 60, Math.ceil(last / 60) * 60) };
}

/**
 * Where the "Now" line goes in a list sorted by time: the number of bookings that have started.
 * Bookings without a time are at the end of the list and never count as started.
 */
export function startedCount(sorted: Pick<Booking, "timeStart">[], now: number): number {
  let n = 0;
  for (const a of sorted) {
    const start = toMinutes(a.timeStart);
    if (start === null || start > now) break;
    n += 1;
  }
  return n;
}

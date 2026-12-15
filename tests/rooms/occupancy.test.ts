import { describe, expect, it } from "vitest";

import {
  buildRoomDay,
  endFromTimeText,
  formatSpan,
  roomChoices,
  roomNow,
  sharedInBatch,
  slotOf,
  type Booking,
} from "@/features/rooms/occupancy";
import type { Room, RoomRules } from "@/features/rooms/types";

// Invented names only: no patient data in tests.
const RULES: RoomRules = { oneGroup: true, defaultMinutes: 60 };

const room = (id: number, name: string, pax: number | null, extra: Partial<Room> = {}): Room => ({
  id,
  name,
  pax,
  note: "",
  sortOrder: id,
  active: true,
  ...extra,
});

const ROOMS = [room(1, "VIP 1", 2), room(2, "VIP 1.1", 2), room(3, "VIP 3", null), room(4, "Old room", 1, { active: false })];

let nextId = 1;
function booking(name: string, roomId: number | null, start: string | null, extra: Partial<Booking> = {}): Booking {
  return {
    id: nextId++,
    customerName: name,
    timeStart: start,
    timeEnd: null,
    roomId,
    room: roomId === null ? "" : (ROOMS.find((r) => r.id === roomId)?.name ?? ""),
    groupId: null,
    status: "scheduled",
    ...extra,
  };
}

describe("slotOf", () => {
  it("uses the end time when it is after the start", () => {
    expect(slotOf({ timeStart: "13:00", timeEnd: "14:30" }, RULES)).toEqual({ start: 780, end: 870, endAssumed: false });
  });
  it("falls back to the usual length without an end, or with an end that is not after the start", () => {
    expect(slotOf({ timeStart: "13:00", timeEnd: null }, RULES)).toEqual({ start: 780, end: 840, endAssumed: true });
    expect(slotOf({ timeStart: "13:00", timeEnd: "12:00" }, RULES)?.endAssumed).toBe(true);
    expect(slotOf({ timeStart: "09:00", timeEnd: null }, { ...RULES, defaultMinutes: 90 })?.end).toBe(630);
  });
  it("has no slot without a start time", () => {
    expect(slotOf({ timeStart: null, timeEnd: "14:00" }, RULES)).toBeNull();
  });
});

describe("buildRoomDay", () => {
  it("puts each booking in its room and leaves the others unassigned", () => {
    const appts = [booking("Tan Mei Ling", 1, "10:00"), booking("Lee Wai Kit", null, "11:00"), booking("Ong Siew Lan", 3, "13:00")];
    const day = buildRoomDay(ROOMS, appts, RULES);
    expect(day.lanes.map((l) => l.room.name)).toEqual(["VIP 1", "VIP 1.1", "VIP 3"]);
    expect(day.lanes[0].blocks).toHaveLength(1);
    expect(day.lanes[1].blocks).toHaveLength(0);
    expect(day.unassigned.map((a) => a.customerName)).toEqual(["Lee Wai Kit"]);
  });

  it("shows a switched-off room only when it has bookings that day", () => {
    expect(buildRoomDay(ROOMS, [], RULES).lanes.some((l) => l.room.name === "Old room")).toBe(false);
    const day = buildRoomDay(ROOMS, [booking("Goh Pei Shan", 4, "09:00")], RULES);
    expect(day.lanes.some((l) => l.room.name === "Old room")).toBe(true);
  });

  it("flags two groups in one room at the same time and stacks them on separate lines", () => {
    const day = buildRoomDay(ROOMS, [booking("Ong Siew Lan", 3, "13:00"), booking("Wong Kah Hoe", 3, "13:30")], RULES);
    const lane = day.lanes.find((l) => l.room.id === 3)!;
    expect(lane.clash).toBe(true);
    expect(lane.blocks.map((b) => b.clash)).toEqual([true, true]);
    expect(lane.blocks.map((b) => b.row)).toEqual([0, 1]);
    expect(lane.rows).toBe(2);
  });

  it("does not flag back-to-back bookings", () => {
    const day = buildRoomDay(
      ROOMS,
      [booking("Ong Siew Lan", 3, "13:00", { timeEnd: "14:00" }), booking("Wong Kah Hoe", 3, "14:00")],
      RULES,
    );
    const lane = day.lanes.find((l) => l.room.id === 3)!;
    expect(lane.clash).toBe(false);
    expect(lane.rows).toBe(1);
  });

  it("draws people of one group who share the room as one block", () => {
    const day = buildRoomDay(
      ROOMS,
      [booking("Lee Wai Kit", 1, "13:00", { groupId: "g1" }), booking("Lee Mei Fong", 1, "13:00", { groupId: "g1", timeEnd: "14:30" })],
      RULES,
    );
    const lane = day.lanes[0];
    expect(lane.blocks).toHaveLength(1);
    expect(lane.blocks[0].appts.map((a) => a.customerName)).toEqual(["Lee Wai Kit", "Lee Mei Fong"]);
    expect(lane.blocks[0].end).toBe(870);
    expect(lane.clash).toBe(false);
    expect(lane.overPax).toBe(false);
  });

  it("flags a group that is bigger than the room's pax", () => {
    const g = { groupId: "g1" };
    const day = buildRoomDay(ROOMS, [booking("A One", 1, "13:00", g), booking("B Two", 1, "13:00", g), booking("C Three", 1, "13:00", g)], RULES);
    expect(day.lanes[0].overPax).toBe(true);
    expect(day.lanes[0].clash).toBe(false);
  });

  it("ignores bookings that did not happen", () => {
    const day = buildRoomDay(
      ROOMS,
      [booking("Ong Siew Lan", 3, "13:00"), booking("Wong Kah Hoe", 3, "13:00", { status: "cancelled" }), booking("Teo Boon Huat", null, "09:00", { status: "no_show" })],
      RULES,
    );
    expect(day.lanes.find((l) => l.room.id === 3)!.clash).toBe(false);
    expect(day.unassigned).toHaveLength(0);
  });

  it("with the one-group rule off, overlap is only a problem when the pax is exceeded", () => {
    const off = { ...RULES, oneGroup: false };
    const two = [booking("A One", 1, "13:00"), booking("B Two", 1, "13:00")];
    expect(buildRoomDay(ROOMS, two, off).lanes[0]).toMatchObject({ clash: false, overPax: false });
    expect(buildRoomDay(ROOMS, [...two, booking("C Three", 1, "13:00")], off).lanes[0].overPax).toBe(true);
  });

  it("widens the board for early and late bookings, and keeps untimed ones aside", () => {
    const day = buildRoomDay(ROOMS, [booking("Early Bird", 1, "07:30"), booking("Night Owl", 3, "19:15"), booking("No Time", 3, null)], RULES);
    expect(day.start).toBe(7 * 60);
    expect(day.end).toBe(21 * 60);
    expect(day.lanes.find((l) => l.room.id === 3)!.untimed.map((a) => a.customerName)).toEqual(["No Time"]);
  });
});

describe("roomNow", () => {
  const day = buildRoomDay(ROOMS, [booking("Tan Mei Ling", 1, "10:00", { timeEnd: "11:30" }), booking("Chong Li Na", 1, "15:00")], RULES);
  const lane = day.lanes[0];
  it("says busy until the block ends", () => {
    expect(roomNow(lane, 10 * 60 + 15)).toMatchObject({ state: "busy", until: 690 });
  });
  it("says free until the next booking, or for the rest of the day", () => {
    expect(roomNow(lane, 12 * 60)).toEqual({ state: "free", until: 900 });
    expect(roomNow(lane, 17 * 60)).toEqual({ state: "free", until: null });
  });
});

describe("roomChoices", () => {
  const taken = booking("Chong Li Na", 1, "15:00");
  const me = { id: null, timeStart: "15:30", timeEnd: "16:30", groupId: null };

  it("marks a room taken by another group, and free ones free", () => {
    const choices = roomChoices(ROOMS, [taken], me, RULES);
    expect(choices.map((c) => [c.room.name, c.state])).toEqual([
      ["VIP 1", "taken"],
      ["VIP 1.1", "free"],
      ["VIP 3", "free"],
    ]);
    expect(choices[0].blockers.map((b) => b.customerName)).toEqual(["Chong Li Na"]);
    expect(choices[0].hint).toBe("Chong Li Na, 3:00 – 4:00 pm");
  });

  it("offers to join the group in a taken room only when the pax still fits", () => {
    expect(roomChoices(ROOMS, [taken], me, RULES)[0].joinWith).toBe(taken.id);
    const full = [booking("A One", 1, "15:00", { groupId: "g" }), booking("B Two", 1, "15:00", { groupId: "g" })];
    expect(roomChoices(ROOMS, full, me, RULES)[0]).toMatchObject({ state: "taken", joinWith: null });
  });

  it("does not let a booking block itself, and counts its own group as company", () => {
    const self = booking("Ng Hui Min", 1, "15:30");
    expect(roomChoices(ROOMS, [self], { ...me, id: self.id }, RULES)[0].state).toBe("free");
    const mate = booking("Ng Hui Ling", 1, "15:30", { groupId: "g9" });
    const c = roomChoices(ROOMS, [mate], { ...me, groupId: "g9" }, RULES)[0];
    expect(c).toMatchObject({ state: "free", people: 2, hint: "With Ng Hui Ling" });
  });

  it("says too small when the group would not fit the pax", () => {
    const g = { groupId: "g3" };
    const mates = [booking("A One", 2, "15:30", g), booking("B Two", 2, "15:30", g)];
    expect(roomChoices(ROOMS, mates, { ...me, groupId: "g3" }, RULES)[1]).toMatchObject({ state: "small", people: 3 });
  });

  it("cannot check anything without a time, and leaves switched-off rooms out unless it is the current one", () => {
    const none = roomChoices(ROOMS, [taken], { ...me, timeStart: null }, RULES);
    expect(none.every((c) => c.state === "unknown")).toBe(true);
    expect(none.some((c) => c.room.name === "Old room")).toBe(false);
    expect(roomChoices(ROOMS, [], { ...me, roomId: 4 }, RULES).some((c) => c.room.name === "Old room")).toBe(true);
  });
});

describe("sharedInBatch", () => {
  const d = (customerName: string, room: string, timeStart: string | null, date: string | null = "2026-12-08") => ({
    customerName,
    room,
    timeStart,
    timeEnd: null,
    date,
  });
  it("finds bookings saved together into one room at an overlapping time", () => {
    expect(sharedInBatch([d("Mr Tan", "VIP 3", "13:00"), d("Mrs Tan", "vip3", "13:30"), d("Lim Ah Kow", "VIP 3", "16:00")], RULES)).toEqual([
      { room: "VIP 3", names: ["Mr Tan", "Mrs Tan"] },
    ]);
  });
  it("ignores other days, other rooms, no room and no time", () => {
    expect(
      sharedInBatch(
        [d("A One", "VIP 3", "13:00"), d("B Two", "VIP 4", "13:00"), d("C Three", "VIP 3", "13:00", "2026-12-09"), d("D Four", "", "13:00"), d("E Five", "VIP 3", null)],
        RULES,
      ),
    ).toEqual([]);
  });
});

describe("endFromTimeText", () => {
  it.each([
    ["1-2pm", "13:00", "14:00"],
    ["1 - 2.30pm", "13:00", "14:30"],
    ["10 to 11.30am", "10:00", "11:30"],
    ["9:30-11am", "09:30", "11:00"],
    ["11-1pm", "11:00", "13:00"],
    ["1pm-2pm", "13:00", "14:00"],
    ["3 until 5", "15:00", "17:00"],
  ])("%s starting %s ends %s", (text, start, end) => {
    expect(endFromTimeText(text, start)).toBe(end);
  });

  it.each([
    ["2pm", "14:00"],
    ["10AM", "10:00"],
    ["", "10:00"],
    ["after hs", null],
    ["2-1pm", "14:00"],
  ])("%s starting %s has no end", (text, start) => {
    expect(endFromTimeText(text, start)).toBeNull();
  });
});

describe("formatSpan", () => {
  it("writes am/pm once when both ends share it", () => {
    expect(formatSpan(780, 870)).toBe("1:00 – 2:30 pm");
    expect(formatSpan(660, 780)).toBe("11:00 am – 1:00 pm");
  });
});

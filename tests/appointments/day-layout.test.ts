import { describe, expect, it } from "vitest";

import { byTime, layoutDoctorDay, NO_DOCTOR, startedCount } from "@/features/appointments/day-layout";
import type { RoomRules } from "@/features/rooms/types";

// Invented names only: no patient data in tests.
const RULES: RoomRules = { oneGroup: true, defaultMinutes: 60 };
const DOCTORS = [
  { name: "Dr Ryan", color: "sky", active: true },
  { name: "Dr Tong", color: "teal", active: true },
  { name: "Dr Old", color: "amber", active: false },
];

let nextId = 1;
function booking(listDoctor: string | null, timeStart: string | null, timeEnd: string | null = null) {
  return { id: nextId++, listDoctor, doctor: listDoctor, timeStart, timeEnd };
}

describe("layoutDoctorDay", () => {
  it("makes a column per active doctor, in the configured order, even with no bookings", () => {
    const day = layoutDoctorDay([booking("Dr Tong", "10:00")], DOCTORS, RULES);
    expect(day.columns.map((c) => [c.name, c.count])).toEqual([
      ["Dr Ryan", 0],
      ["Dr Tong", 1],
    ]);
    expect(day.columns[1].hue).toBe("teal");
  });

  it("shows a switched-off doctor only on a day it has bookings, and unknown names last", () => {
    const day = layoutDoctorDay([booking("Dr Old", "10:00"), booking(null, "11:00"), booking("Dr Visiting", "12:00")], DOCTORS, RULES);
    expect(day.columns.map((c) => c.name)).toEqual(["Dr Ryan", "Dr Tong", "Dr Old", "Dr Visiting", NO_DOCTOR]);
  });

  it("places a booking by its time and gives it the usual length without an end", () => {
    const day = layoutDoctorDay([booking("Dr Tong", "13:30", "15:00"), booking("Dr Tong", "16:00")], DOCTORS, RULES);
    expect(day.columns[1].blocks.map((b) => [b.start, b.end, b.endAssumed, b.lane, b.lanes])).toEqual([
      [810, 900, false, 0, 1],
      [960, 1020, true, 0, 1],
    ]);
  });

  it("puts bookings at the same time side by side, and only those", () => {
    const day = layoutDoctorDay(
      [booking("Dr Tong", "09:00", "10:30"), booking("Dr Tong", "10:00"), booking("Dr Tong", "10:00"), booking("Dr Tong", "13:00")],
      DOCTORS,
      RULES,
    );
    const col = day.columns[1];
    expect(col.blocks.map((b) => [b.lane, b.lanes])).toEqual([
      [0, 3],
      [1, 3],
      [2, 3],
      [0, 1],
    ]);
    expect(col.lanes).toBe(3);
  });

  it("reuses a lane once its booking has ended", () => {
    const day = layoutDoctorDay(
      [booking("Dr Tong", "09:00", "10:00"), booking("Dr Tong", "09:30", "11:00"), booking("Dr Tong", "10:00", "11:00")],
      DOCTORS,
      RULES,
    );
    expect(day.columns[1].blocks.map((b) => [b.lane, b.lanes])).toEqual([
      [0, 2],
      [1, 2],
      [0, 2],
    ]);
  });

  it("never draws a block shorter than half an hour", () => {
    const day = layoutDoctorDay([booking("Dr Tong", "11:30", "11:40")], DOCTORS, RULES);
    expect(day.columns[1].blocks[0]).toMatchObject({ start: 690, end: 720 });
  });

  it("keeps bookings without a time out of the grid", () => {
    const day = layoutDoctorDay([booking("Dr Tong", null), booking("Dr Tong", "10:00")], DOCTORS, RULES);
    expect(day.columns[1].blocks).toHaveLength(1);
    expect(day.columns[1].untimed).toHaveLength(1);
    expect(day.columns[1].count).toBe(2);
  });

  it("shows 9 am to 6 pm, wider when a booking is earlier or later", () => {
    expect(layoutDoctorDay([], DOCTORS, RULES)).toMatchObject({ start: 540, end: 1080 });
    expect(layoutDoctorDay([booking("Dr Tong", "07:30"), booking("Dr Ryan", "19:15")], DOCTORS, RULES)).toMatchObject({ start: 420, end: 1260 });
  });
});

describe("byTime and startedCount", () => {
  const rows = [booking("Dr Tong", "15:00"), booking("Dr Tong", null), booking("Dr Ryan", "09:00"), booking("Dr Tong", "13:30")].sort(byTime);
  it("sorts by time with untimed bookings last", () => {
    expect(rows.map((r) => r.timeStart)).toEqual(["09:00", "13:30", "15:00", null]);
  });
  it("counts the bookings that have started, for the Now line in the list", () => {
    expect(startedCount(rows, 8 * 60)).toBe(0);
    expect(startedCount(rows, 13 * 60 + 30)).toBe(2);
    expect(startedCount(rows, 14 * 60 + 20)).toBe(2);
    expect(startedCount(rows, 23 * 60)).toBe(3);
  });
});

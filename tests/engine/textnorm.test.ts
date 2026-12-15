import { describe, expect, test } from "vitest";

import {
  cleanSpaces,
  findDocRefs,
  maskId,
  nameKey,
  nameScore,
  nameVariants,
  NRIC_RE,
  parseApptPeriod,
  parseDateExpr,
  parsePeriod,
  parseTime,
} from "@/lib/engine";
import { pyInt, pyRound, pySplit, pyStrip, pyTitle, re } from "@/lib/engine/pyre";

describe("times", () => {
  test.each([
    ["10AM", "10:00"], ["3pm", "15:00"], ["1:30pm", "13:30"], ["1-2pm", "13:00"], ["09:30AM", "09:30"],
    ["9.30am", "09:30"], ["12pm", "12:00"], ["330pm", "15:30"], ["2pm+", "14:00"], ["8:15AM", "08:15"],
    ["11 -11:30am", "11:00"], ["930AM", "09:30"], ["2.30", "14:30"], ["10am-", "10:00"], ["2 to 3pm", "14:00"],
    ["1 30pm", "13:30"], ["1130am", "11:30"], ["after Hs", null], ["", null], ["3 to 4pm", "15:00"],
  ])("parseTime(%j) = %j", (raw, expected) => {
    expect(parseTime(raw)).toBe(expected);
  });
});

describe("names", () => {
  test("keys and variants", () => {
    expect(nameKey("Dato Seri Lim kok wah (MJO)")).toBe("LIM KOK WAH");
    expect(nameVariants("TAN AH KOW @TAN AH HOCK (MJO)")).toEqual(["TAN AH KOW", "TAN AH HOCK"]);
    expect(nameKey("Rahman bin Salleh")).toBe("RAHMAN SALLEH");
  });

  // Invented names with the shapes that matter: reordered tokens, one token different, one letter different,
  // a single name against a full name, a nickname against a Chinese name, two people sharing a surname.
  test.each([
    ["TAN WEI SHEN VICTOR", "Victor Tan", 90, 100],
    ["ONG BENG KING", "Ong Beng Wee", 75, 89],
    ["Cheong Sioh Ling", "Cheong Soh Ling", 90, 100],
    ["SUDARMONO HALIM", "Sudarmono", 75, 89],
    ["CHAI MEI HUA", "Kristi", 0, 60],
    ["LEE MEI FONG", "LEE SIEW HUI", 0, 74],
  ])("nameScore(%s, %s) in [%i, %i]", (a, b, low, high) => {
    const s = nameScore(nameVariants(a), nameVariants(b));
    expect(s).toBeGreaterThanOrEqual(low);
    expect(s).toBeLessThanOrEqual(high);
  });
});

test("document refs", () => {
  const text =
    "Package: AO-HSCMW-KPMG-DO01706 MJM-HQ-D000217 HSC(MW)-OCCB00404 IV/1/000989 HCS-261590 " +
    "900101-10-5678 MY12345678 IGF-1 CT-DNA";
  expect(findDocRefs(text, ["HSCMW-KPMG"])).toEqual([
    "HSCMW-KPMG-DO01706", "MJM-HQ-D000217", "HSC(MW)-OCCB00404", "IV/1/000989", "HCS-261590",
  ]);
});

test("dates and periods", () => {
  const t = "2026-12-03"; // Thursday
  expect(parseDateExpr("27/10", t)).toBe("2026-10-27");
  expect(parseDateExpr("tmr", t)).toBe("2026-12-04");
  expect(parseDateExpr("tue", t)).toBe("2026-12-08");
  expect(parseDateExpr("27 Oct", t)).toBe("2026-10-27");
  expect(parsePeriod("2026-10", t)).toEqual(["2026-10-01", "2026-10-31"]);
  expect(parsePeriod("1/10-15/10", t)).toEqual(["2026-10-01", "2026-10-15"]);
  expect(parsePeriod("oct", t)).toEqual(["2026-10-01", "2026-10-31"]);
  expect(parsePeriod("lastmonth", t)).toEqual(["2026-11-01", "2026-11-30"]);
});

test("NRIC masking", () => {
  expect(maskId("900101-10-5678")).toBe("******-**-5678");
  expect(maskId("EK1234567")).toBe("*****4567");
  expect(NRIC_RE.search("ic 900101-10-5678 ok")?.[0]).toBe("900101-10-5678");
  expect(NRIC_RE.sub("[ID]", "a 900101105678 b 900101-14-1234")).toBe("a [ID] b [ID]");
});

test("appointment periods run to the end of the week / month", () => {
  const t = "2026-12-04"; // Friday
  expect(parseApptPeriod("this month", t)).toEqual(["2026-12-01", "2026-12-31"]);
  expect(parseApptPeriod("next month", t)).toEqual(["2027-01-01", "2027-01-31"]);
  expect(parseApptPeriod("this week", t)).toEqual(["2026-11-30", "2026-12-06"]);
  expect(parseApptPeriod("next week", t)).toEqual(["2026-12-07", "2026-12-13"]);
  expect(parseApptPeriod("1/12 - 31/12", t)).toEqual(["2026-12-01", "2026-12-31"]);
  expect(parseApptPeriod("1/12-31/12", t)).toEqual(["2026-12-01", "2026-12-31"]);
  expect(parseApptPeriod("1/12 to 31/12", t)).toEqual(["2026-12-01", "2026-12-31"]);
  expect(parseApptPeriod("dec", t)).toEqual(["2026-12-01", "2026-12-31"]);
  expect(parseApptPeriod("jan", t)).toEqual(["2027-01-01", "2027-01-31"]);
  expect(parseApptPeriod("oct 2026", t)).toEqual(["2026-10-01", "2026-10-31"]);
  expect(parseApptPeriod("27/10", t)).toEqual(["2026-10-27", "2026-10-27"]);
  expect(parseApptPeriod("tomorrow", t)).toEqual(["2026-12-05", "2026-12-05"]);
  expect(parseApptPeriod("tue", t)).toEqual(["2026-12-08", "2026-12-08"]);
  expect(parseApptPeriod("165", t)).toBeNull();
});

describe("Python-compatible text primitives", () => {
  test("word boundaries, digits and whitespace follow Python's Unicode rules", () => {
    // In Python a CJK character is a word character, so there is no boundary between it and a letter.
    expect(re(String.raw`\bmjo\b`, "i").test("陈MJO")).toBe(false);
    expect(re(String.raw`\bmjo\b`, "i").test("陈 MJO")).toBe(true);
    // Full-width digits are digits.
    expect(re(String.raw`(\d{1,2})pm`).search("１０pm")?.[1]).toBe("１０");
    expect(pyInt("１０")).toBe(10);
    expect(parseTime("１０am")).toBe("10:00");
    // \x1c-\x1f and \x85 are whitespace in Python but not for trim(); ﻿ is the other way round.
    expect(pyStrip("\x1c a \x85")).toBe("a");
    expect(pyStrip("﻿a")).toBe("﻿a");
    expect(pySplit(" a　b\tc\n")).toEqual(["a", "b", "c"]);
    expect(cleanSpaces(" a  b \n c ")).toBe("a b c");
  });

  test("dot and dollar", () => {
    // Python's dot matches a carriage return; `$` also matches before a final newline.
    expect(re("^a.b$").test("a\rb")).toBe(true);
    expect(re("^a.b$").test("a\nb")).toBe(false);
    expect(re("^ab$").test("ab\n")).toBe(true);
    expect(re("ab").fullmatch("ab\n")).toBeNull();
    expect(re("(?i)^(vip)").match("VIP 3")?.[1]).toBe("VIP");
    expect(re("b").match("ab")).toBeNull();
  });

  test("sub with a function, finditer and split", () => {
    const seen: Array<[string, string, number]> = [];
    const out = re(String.raw`(\d+)-(\w+)`).sub((m) => {
      seen.push([m[1], m[2], m.index]);
      return `<${m[2]}:${m[1]}>`;
    }, "a 12-xy b 3-z");
    expect(out).toBe("a <xy:12> b <z:3>");
    expect(seen).toEqual([["12", "xy", 2], ["3", "z", 10]]);
    expect(re("[a-z]+").finditer("ab 12 cd").map((m) => [m[0], m.index])).toEqual([["ab", 0], ["cd", 6]]);
    expect(re(String.raw`\s*[;|]\s*`).split("a ; b|c")).toEqual(["a", "b", "c"]);
    expect(NRIC_RE.sub((m) => `[${m[0].length}]`, "x 900101-10-5678 y")).toBe("x [14] y");
  });

  test("rounding and title case", () => {
    expect([0.5, 1.5, 2.5, 82.5, 87.5, 87.49, 87.51].map(pyRound)).toEqual([0, 2, 2, 82, 88, 87, 88]);
    expect(pyTitle("tresure")).toBe("Tresure");
    expect(pyTitle("ROOM 12 bed")).toBe("Room 12 Bed");
  });
});

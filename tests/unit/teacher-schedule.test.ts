import { describe, expect, it } from "vitest";
import { crossBranchOverlaps, findTightChanges, mondayIndex, totalHours, weekKeys, weekStartKey } from "@/lib/services/operations/teacher-schedule";
import { minuteOfDayInZone } from "@/lib/utils/dates";

describe("week keys", () => {
  it("snaps any day to the Monday of its week", () => {
    expect(weekStartKey("2026-10-26")).toBe("2026-10-26"); // Monday
    expect(weekStartKey("2026-10-29")).toBe("2026-10-26"); // Thursday
    expect(weekStartKey("2026-11-01")).toBe("2026-10-26"); // Sunday belongs to the week before
  });

  it("lists Monday → Sunday across a month boundary", () => {
    expect(weekKeys("2026-10-26")).toEqual(["2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01"]);
  });

  it("maps JS weekdays to Monday-first columns", () => {
    expect([1, 2, 3, 4, 5, 6, 0].map(mondayIndex)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
});

describe("minuteOfDayInZone", () => {
  it("reads the wall clock of the branch", () => {
    const t = "2026-10-26T07:30:00Z";
    expect(minuteOfDayInZone(t, "Asia/Jakarta")).toBe(14 * 60 + 30); // WIB +7
    expect(minuteOfDayInZone(t, "Asia/Makassar")).toBe(15 * 60 + 30); // WITA +8
    expect(minuteOfDayInZone(t, "Asia/Jayapura")).toBe(16 * 60 + 30); // WIT +9
  });

  it("returns 0 at local midnight, not 24:00", () => {
    expect(minuteOfDayInZone("2026-10-26T17:00:00Z", "Asia/Jakarta")).toBe(0);
  });
});

const ev = (id: string, branchCode: string, start: string, end: string) => ({
  id,
  branchCode,
  startsAt: `2026-10-26T${start}:00Z`,
  endsAt: `2026-10-26T${end}:00Z`,
});

describe("findTightChanges", () => {
  it("flags a branch change with too little travel time", () => {
    const out = findTightChanges([ev("b", "BSD", "05:30", "06:30"), ev("a", "JKT", "04:00", "05:00")]);
    expect(out).toEqual([{ fromId: "a", toId: "b", fromBranch: "JKT", toBranch: "BSD", gapMinutes: 30 }]);
  });

  it("reports overlaps as a negative gap", () => {
    expect(findTightChanges([ev("a", "JKT", "04:00", "05:00"), ev("b", "BSD", "04:30", "05:30")])[0]?.gapMinutes).toBe(-30);
  });

  it("ignores back-to-back at the same branch and changes with enough time", () => {
    expect(
      findTightChanges([ev("a", "JKT", "04:00", "05:00"), ev("b", "JKT", "05:00", "06:00"), ev("c", "BSD", "07:00", "08:00")]),
    ).toEqual([]);
  });

  it("honours a custom minimum gap", () => {
    expect(findTightChanges([ev("a", "JKT", "04:00", "05:00"), ev("b", "BSD", "06:00", "07:00")], 90)).toHaveLength(1);
  });
});

describe("crossBranchOverlaps", () => {
  const others = [{ dayOfWeek: 1, startTime: "13:00", endTime: "16:00", branchCode: "BSD" }];

  it("finds a window that overlaps another branch on the same day", () => {
    const out = crossBranchOverlaps([{ dayOfWeek: 1, startTime: "15:00", endTime: "18:00" }], others);
    expect(out).toEqual([{ index: 0, branchCode: "BSD", other: others[0] }]);
  });

  it("allows touching windows and other days", () => {
    expect(
      crossBranchOverlaps(
        [
          { dayOfWeek: 1, startTime: "16:00", endTime: "18:00" },
          { dayOfWeek: 1, startTime: "09:00", endTime: "13:00" },
          { dayOfWeek: 2, startTime: "13:00", endTime: "16:00" },
        ],
        others,
      ),
    ).toEqual([]);
  });

  it("returns the index of every clashing row", () => {
    const out = crossBranchOverlaps(
      [
        { dayOfWeek: 2, startTime: "09:00", endTime: "10:00" },
        { dayOfWeek: 1, startTime: "12:00", endTime: "17:00" },
      ],
      others,
    );
    expect(out.map((c) => c.index)).toEqual([1]);
  });
});

describe("totalHours", () => {
  it("sums durations to one decimal", () => {
    expect(totalHours([ev("a", "JKT", "04:00", "05:30"), ev("b", "JKT", "06:00", "06:45")])).toBe(2.3);
    expect(totalHours([])).toBe(0);
  });
});

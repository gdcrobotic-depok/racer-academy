import { describe, expect, it } from "vitest";
import { buildSlotCandidates, overlaps, removeConflicts } from "@/lib/services/crm/slot-math";
import { dateKeyInZone, zonedTimeToUtc } from "@/lib/utils/dates";

const iso = (d: Date) => d.toISOString();

describe("zonedTimeToUtc", () => {
  it("converts WIB (UTC+7) wall time", () => {
    expect(iso(zonedTimeToUtc("2026-11-02", 9 * 60, "Asia/Jakarta"))).toBe("2026-11-02T02:00:00.000Z");
  });

  it("converts WITA (UTC+8) and WIT (UTC+9)", () => {
    expect(iso(zonedTimeToUtc("2026-11-02", 9 * 60, "Asia/Makassar"))).toBe("2026-11-02T01:00:00.000Z");
    expect(iso(zonedTimeToUtc("2026-11-02", 9 * 60, "Asia/Jayapura"))).toBe("2026-11-02T00:00:00.000Z");
  });

  it("handles early-morning times that are the previous UTC day", () => {
    expect(iso(zonedTimeToUtc("2026-11-02", 6 * 60, "Asia/Jakarta"))).toBe("2026-11-01T23:00:00.000Z");
    expect(dateKeyInZone("2026-11-01T23:00:00.000Z", "Asia/Jakarta")).toBe("2026-11-02");
  });
});

describe("buildSlotCandidates", () => {
  // 2026-11-02 is a Monday.
  const base = {
    windows: [{ dayOfWeek: 1, startMinute: 14 * 60, endMinute: 17 * 60 }],
    timeZone: "Asia/Jakarta",
    notBefore: new Date("2026-01-01T00:00:00Z"),
  };

  it("cuts a window into slots with breaks", () => {
    const slots = buildSlotCandidates({
      ...base,
      fromDate: "2026-11-02",
      toDate: "2026-11-02",
      durationMinutes: 60,
      breakMinutes: 15,
    });
    // 14:00, 15:15 fit; 16:30 + 60 > 17:00 does not.
    expect(slots.map((s) => iso(s.startsAt))).toEqual(["2026-11-02T07:00:00.000Z", "2026-11-02T08:15:00.000Z"]);
    expect(iso(slots[0]!.endsAt)).toBe("2026-11-02T08:00:00.000Z");
  });

  it("only uses matching weekdays across a range", () => {
    const slots = buildSlotCandidates({
      ...base,
      fromDate: "2026-11-01",
      toDate: "2026-11-15",
      durationMinutes: 90,
      breakMinutes: 0,
    });
    // Two Mondays (2nd, 9th) × two 90-min slots.
    expect(slots).toHaveLength(4);
  });

  it("drops slots in the past", () => {
    const slots = buildSlotCandidates({
      ...base,
      fromDate: "2026-11-02",
      toDate: "2026-11-02",
      durationMinutes: 60,
      breakMinutes: 0,
      notBefore: new Date("2026-11-02T07:30:00Z"),
    });
    expect(slots.map((s) => iso(s.startsAt))).toEqual(["2026-11-02T08:00:00.000Z", "2026-11-02T09:00:00.000Z"]);
  });
});

describe("removeConflicts", () => {
  const at = (h: number, m = 0) => new Date(Date.UTC(2026, 10, 2, h, m));

  it("treats touching intervals as free", () => {
    expect(overlaps({ startsAt: at(7), endsAt: at(8) }, { startsAt: at(8), endsAt: at(9) })).toBe(false);
  });

  it("removes candidates clashing with busy time and with each other", () => {
    const candidates = [
      { startsAt: at(7), endsAt: at(8) },
      { startsAt: at(7, 30), endsAt: at(8, 30) }, // overlaps the first candidate
      { startsAt: at(9), endsAt: at(10) }, // overlaps a class session
      { startsAt: at(10), endsAt: at(11) },
    ];
    const busy = [{ startsAt: at(9, 30), endsAt: at(10) }];
    expect(removeConflicts(candidates, busy).map((c) => c.startsAt.getUTCHours())).toEqual([7, 10]);
  });
});

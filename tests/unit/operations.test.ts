import { describe, expect, it } from "vitest";
import { hhmmToMinutes, scheduleSummary } from "@/lib/constants/operations";
import { buildSlotCandidates } from "@/lib/services/crm/slot-math";
import { convertLeadSchema } from "@/lib/validations/conversion";
import { createBatchSchema } from "@/lib/validations/batch";
import { pinSchema } from "@/lib/validations/attendance";

const UUID = "6f1c4e0a-1111-4aaa-8aaa-000000000001";

describe("schedule helpers", () => {
  it("converts HH:MM", () => {
    expect(hhmmToMinutes("09:30")).toBe(570);
    expect(hhmmToMinutes("00:00")).toBe(0);
  });

  it("summarises weekly rules in day order", () => {
    expect(
      scheduleSummary([
        { dayOfWeek: 4, startMinute: 900, endMinute: 990 },
        { dayOfWeek: 1, startMinute: 900, endMinute: 990 },
      ]),
    ).toBe("Mon 15:00–16:30 · Thu 15:00–16:30");
  });

  it("turns one weekly rule into one session per matching day (session generator basis)", () => {
    const rule = { dayOfWeek: 6, startMinute: 540, endMinute: 630 };
    const sessions = buildSlotCandidates({
      fromDate: "2026-11-01",
      toDate: "2026-11-30",
      windows: [rule],
      durationMinutes: rule.endMinute - rule.startMinute,
      breakMinutes: 0,
      timeZone: "Asia/Jakarta",
      notBefore: new Date("2026-01-01T00:00:00Z"),
    });
    // Saturdays in Nov 2026: 7, 14, 21, 28 — 09:00 WIB = 02:00 UTC.
    expect(sessions.map((s) => s.startsAt.toISOString())).toEqual([
      "2026-11-07T02:00:00.000Z",
      "2026-11-14T02:00:00.000Z",
      "2026-11-21T02:00:00.000Z",
      "2026-11-28T02:00:00.000Z",
    ]);
  });
});

describe("createBatchSchema", () => {
  const base = {
    branchId: UUID,
    courseId: UUID,
    primaryTeacherId: UUID,
    defaultRoomId: UUID,
    name: "Python Sabtu",
    capacity: 8,
    startDate: "2026-11-07",
    endDate: "",
    generateWeeks: 8,
    schedules: [{ dayOfWeek: 6, startTime: "09:00", endTime: "10:30", roomId: "" }],
  };

  it("accepts a valid batch and normalises empty room to undefined", () => {
    const parsed = createBatchSchema.parse(base);
    expect(parsed.schedules[0]!.roomId).toBeUndefined();
  });

  it("rejects a time that ends before it starts", () => {
    const r = createBatchSchema.safeParse({ ...base, schedules: [{ dayOfWeek: 6, startTime: "10:30", endTime: "09:00" }] });
    expect(r.success).toBe(false);
  });

  it("requires at least one weekly time", () => {
    expect(createBatchSchema.safeParse({ ...base, schedules: [] }).success).toBe(false);
  });
});

describe("convertLeadSchema", () => {
  const base = {
    leadId: UUID,
    guardianMode: "new" as const,
    guardianName: "Ibu Sari",
    guardianPhone: "0812 3456 7890",
    guardianEmail: "",
    relationship: "MOTHER" as const,
    studentName: "Raka",
    photoConsent: true,
  };

  it("accepts a new guardian with a valid phone", () => {
    expect(convertLeadSchema.safeParse(base).success).toBe(true);
  });

  it("requires a valid phone for a new guardian", () => {
    const r = convertLeadSchema.safeParse({ ...base, guardianPhone: "123" });
    expect(r.success).toBe(false);
  });

  it("requires the guardian id when linking an existing guardian", () => {
    expect(convertLeadSchema.safeParse({ ...base, guardianMode: "existing" }).success).toBe(false);
    expect(convertLeadSchema.safeParse({ ...base, guardianMode: "existing", existingGuardianId: UUID }).success).toBe(true);
  });

  it("requires a start date when a batch is chosen", () => {
    expect(convertLeadSchema.safeParse({ ...base, batchId: UUID }).success).toBe(false);
    expect(convertLeadSchema.safeParse({ ...base, batchId: UUID, startDate: "2026-11-07" }).success).toBe(true);
  });
});

describe("pinSchema", () => {
  it("accepts a reasonable PIN", () => {
    expect(pinSchema.safeParse({ pin: "482915", confirm: "482915" }).success).toBe(true);
  });

  it("rejects weak, mismatched or non-numeric PINs", () => {
    expect(pinSchema.safeParse({ pin: "123456", confirm: "123456" }).success).toBe(false);
    expect(pinSchema.safeParse({ pin: "777777", confirm: "777777" }).success).toBe(false);
    expect(pinSchema.safeParse({ pin: "482915", confirm: "482916" }).success).toBe(false);
    expect(pinSchema.safeParse({ pin: "48a915", confirm: "48a915" }).success).toBe(false);
  });
});

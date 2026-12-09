import { describe, expect, it } from "vitest";
import { LEAD_STATUSES } from "@/lib/constants/crm";
import { assertTransition, canTransition, isManualTransition } from "@/lib/services/crm/lead-state";
import { AppError } from "@/lib/utils/errors";

describe("lead state machine", () => {
  it("follows the funnel", () => {
    expect(canTransition("NEW", "TRIAL_BOOKED")).toBe(true);
    expect(canTransition("TRIAL_BOOKED", "ATTENDED")).toBe(true);
    expect(canTransition("ATTENDED", "CONVERTED")).toBe(true);
  });

  it("never skips the trial", () => {
    expect(canTransition("NEW", "ATTENDED")).toBe(false);
    expect(canTransition("NEW", "CONVERTED")).toBe(false);
  });

  it("treats CONVERTED as terminal", () => {
    for (const to of LEAD_STATUSES) expect(canTransition("CONVERTED", to)).toBe(false);
  });

  it("only allows drop and reopen by hand", () => {
    expect(isManualTransition("NEW", "DROPPED")).toBe(true);
    expect(isManualTransition("ATTENDED", "DROPPED")).toBe(true);
    expect(isManualTransition("DROPPED", "NEW")).toBe(true);
    expect(isManualTransition("NEW", "TRIAL_BOOKED")).toBe(false);
    expect(isManualTransition("TRIAL_BOOKED", "ATTENDED")).toBe(false);
    expect(isManualTransition("TRIAL_BOOKED", "NEW")).toBe(false);
    expect(isManualTransition("ATTENDED", "CONVERTED")).toBe(false);
    expect(isManualTransition("CONVERTED", "DROPPED")).toBe(false);
  });

  it("throws a CONFLICT AppError for invalid moves", () => {
    expect(() => assertTransition("DROPPED", "ATTENDED")).toThrowError(AppError);
    try {
      assertTransition("DROPPED", "ATTENDED");
    } catch (e) {
      expect((e as AppError).code).toBe("CONFLICT");
    }
  });
});

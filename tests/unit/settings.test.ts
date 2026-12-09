import { describe, expect, it } from "vitest";
import { allowedVariables, SAMPLE_VARS, unknownVariables } from "@/lib/services/notifications/template-catalog";
import { DEFAULT_TEMPLATES } from "@/lib/services/notifications/templates";
import { renderTemplate } from "@/lib/services/notifications/render-template";
import { availabilitySchema, grantRoleSchema, inviteStaffSchema, templateSchema } from "@/lib/validations/settings";

const UUID = "6f1c4e0a-1111-4aaa-8aaa-000000000001";

describe("role grants follow the branch rules", () => {
  const grant = (role: string, branchId?: string) => grantRoleSchema.safeParse({ userId: UUID, role, branchId }).success;

  it("super admin is global only", () => {
    expect(grant("SUPER_ADMIN")).toBe(true);
    expect(grant("SUPER_ADMIN", UUID)).toBe(false);
  });
  it("managers and teachers need a branch", () => {
    expect(grant("BRANCH_MANAGER")).toBe(false);
    expect(grant("TEACHER", UUID)).toBe(true);
  });
  it("finance may be global or branch-scoped", () => {
    expect(grant("FINANCE")).toBe(true);
    expect(grant("FINANCE", UUID)).toBe(true);
  });
  it("portal roles cannot be granted from settings", () => {
    expect(grant("PARENT", UUID)).toBe(false);
  });
  it("invites need at least one role and lower-case the email", () => {
    expect(inviteStaffSchema.safeParse({ email: "a@b.co", fullName: "Ana", grants: [] }).success).toBe(false);
    expect(inviteStaffSchema.parse({ email: "Ana@B.co", fullName: "Ana", grants: [{ role: "FINANCE" }] }).email).toBe("ana@b.co");
  });
});

describe("availability", () => {
  const parse = (windows: { dayOfWeek: number; startTime: string; endTime: string }[]) =>
    availabilitySchema.safeParse({ teacherId: UUID, branchId: UUID, windows });

  it("accepts separate windows on the same day", () => {
    expect(parse([{ dayOfWeek: 6, startTime: "09:00", endTime: "12:00" }, { dayOfWeek: 6, startTime: "13:00", endTime: "16:00" }]).success).toBe(true);
  });
  it("rejects overlaps, inverted and too-short windows", () => {
    expect(parse([{ dayOfWeek: 6, startTime: "09:00", endTime: "12:00" }, { dayOfWeek: 6, startTime: "11:30", endTime: "14:00" }]).success).toBe(false);
    expect(parse([{ dayOfWeek: 1, startTime: "15:00", endTime: "14:00" }]).success).toBe(false);
    expect(parse([{ dayOfWeek: 1, startTime: "15:00", endTime: "15:15" }]).success).toBe(false);
  });
  it("reports the offending row index", () => {
    const r = parse([{ dayOfWeek: 2, startTime: "09:00", endTime: "12:00" }, { dayOfWeek: 2, startTime: "10:00", endTime: "11:00" }]);
    expect(r.success).toBe(false);
    expect(r.error!.issues.some((i) => i.path[0] === "windows" && i.path[1] === 1)).toBe(true);
  });
});

describe("template catalogue", () => {
  it("offers exactly the variables the services send", () => {
    expect(allowedVariables("PAYMENT_RECEIVED")).toEqual(["amount", "childName", "invoiceNumber", "paidDate", "parentName", "payUrl"]);
  });
  it("flags variables an event cannot fill", () => {
    expect(unknownVariables("BADGE_AWARDED", "Halo {{parentName}} {{invoiceNumber}}")).toEqual(["invoiceNumber"]);
  });
  it("has sample data for every default template (preview never breaks)", () => {
    for (const t of DEFAULT_TEMPLATES) {
      expect(() => renderTemplate(t.body, SAMPLE_VARS)).not.toThrow();
      if (t.subject) expect(() => renderTemplate(t.subject!, SAMPLE_VARS)).not.toThrow();
    }
  });
  it("enforces channel rules", () => {
    const base = { event: "INVOICE_ISSUED", locale: "id", isActive: true, body: "Halo {{parentName}}, tagihan {{invoiceNumber}}" };
    expect(templateSchema.safeParse({ ...base, channel: "EMAIL" }).success).toBe(false); // needs a subject
    expect(templateSchema.safeParse({ ...base, channel: "EMAIL", subject: "Tagihan" }).success).toBe(true);
    expect(templateSchema.safeParse({ ...base, channel: "WHATSAPP", body: "x".repeat(1100) }).success).toBe(false);
    expect(templateSchema.safeParse({ ...base, channel: "WHATSAPP", providerTemplateName: "Bad Name" }).success).toBe(false);
  });
});

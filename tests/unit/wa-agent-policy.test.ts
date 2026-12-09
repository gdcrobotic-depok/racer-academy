import { describe, expect, it } from "vitest";
import { cleanDraft, decideOutcome, foreignLinks, redactNumbers, type OutcomeInput } from "@/lib/services/whatsapp/agent/policy";

const base: OutcomeInput = {
  autopilot: true,
  draft: "Halo Bapak/Ibu, kelas Python cocok untuk usia 10–14 tahun. Tim RACER Robotic",
  review: { decision: "auto", risk: "low", reason: "Routine program question." },
  escalated: false,
  pendingActionCount: 0,
};

describe("decideOutcome: the Supervisor proposes, code has the last word", () => {
  it("auto-sends only with autopilot on, decision auto and low risk", () => {
    expect(decideOutcome(base).outcome).toBe("AUTO_SEND");
  });

  it("keeps everything for approval while autopilot is off (the default)", () => {
    expect(decideOutcome({ ...base, autopilot: false }).outcome).toBe("PENDING_APPROVAL");
  });

  it("holds back medium/high risk even when the Supervisor says auto", () => {
    expect(decideOutcome({ ...base, review: { ...base.review!, risk: "medium" } }).outcome).toBe("PENDING_APPROVAL");
  });

  it("never auto-sends a reply that books a trial", () => {
    expect(decideOutcome({ ...base, pendingActionCount: 1 }).outcome).toBe("PENDING_APPROVAL");
  });

  it("never auto-sends links outside racerrobotic.id", () => {
    expect(decideOutcome({ ...base, draft: "Bayar di https://evil.example/pay ya" }).outcome).toBe("PENDING_APPROVAL");
    expect(decideOutcome({ ...base, draft: "Info lengkap: https://racerrobotic.id/kelas." }).outcome).toBe("AUTO_SEND");
  });

  it("follows approval / escalate / no_reply verdicts", () => {
    expect(decideOutcome({ ...base, review: { ...base.review!, decision: "approval" } }).outcome).toBe("PENDING_APPROVAL");
    expect(decideOutcome({ ...base, review: { ...base.review!, decision: "escalate" } }).outcome).toBe("ESCALATED");
    expect(decideOutcome({ ...base, review: { ...base.review!, decision: "no_reply" } }).outcome).toBe("NO_REPLY");
  });

  it("escalation by the specialist wins over an auto verdict", () => {
    expect(decideOutcome({ ...base, escalated: true }).outcome).toBe("ESCALATED");
  });

  it("asks for approval when the review is missing, and skips empty drafts", () => {
    expect(decideOutcome({ ...base, review: null }).outcome).toBe("PENDING_APPROVAL");
    expect(decideOutcome({ ...base, draft: "NO_REPLY" }).outcome).toBe("NO_REPLY");
    expect(decideOutcome({ ...base, draft: "  " }).outcome).toBe("NO_REPLY");
  });
});

describe("helpers", () => {
  it("finds foreign links, allowing racerrobotic.id and its subdomains", () => {
    expect(foreignLinks("lihat www.racerrobotic.id dan https://app.racerrobotic.id/pay/x")).toEqual([]);
    expect(foreignLinks("cek bit.ly/abc atau http://racerrobotic.id.evil.com")).toEqual(["bit.ly/abc", "http://racerrobotic.id.evil.com"]);
    expect(foreignLinks("biaya Rp 450.000/bulan")).toEqual([]);
  });

  it("masks phone numbers from other chats", () => {
    expect(redactNumbers("hubungi 0812-3456-7890 atau +62 812 3456 7890")).toBe("hubungi [nomor] atau [nomor]");
    expect(redactNumbers("kelas 90 menit, Rp 450.000")).toBe("kelas 90 menit, Rp 450.000");
  });

  it("cleans quotes and code fences around a draft", () => {
    expect(cleanDraft('"Halo Bapak"')).toBe("Halo Bapak");
    expect(cleanDraft("```\nHalo\n```")).toBe("Halo");
  });
});

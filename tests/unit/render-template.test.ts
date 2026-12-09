import { describe, expect, it } from "vitest";
import {
  escapeHtml,
  placeholderNames,
  renderTemplate,
  TemplateError,
} from "@/lib/services/notifications/render-template";
import { DEFAULT_TEMPLATES } from "@/lib/services/notifications/templates";

describe("renderTemplate", () => {
  it("fills placeholders, tolerating inner spaces", () => {
    expect(renderTemplate("Halo {{name}}, jam {{ time }}", { name: "Budi", time: "15.00 WIB" })).toBe(
      "Halo Budi, jam 15.00 WIB",
    );
  });

  it("fails loudly on a missing variable", () => {
    expect(() => renderTemplate("Halo {{name}}", {})).toThrowError(TemplateError);
  });

  it("lists placeholders in first-appearance order for WhatsApp parameters", () => {
    expect(placeholderNames("{{a}} {{b}} {{a}} {{c}}")).toEqual(["a", "b", "c"]);
  });

  it("escapes HTML for email bodies", () => {
    expect(escapeHtml(`<script>"x"&'y'</script>`)).toBe("&lt;script&gt;&quot;x&quot;&amp;&#39;y&#39;&lt;/script&gt;");
  });
});

describe("default templates", () => {
  // Union of every variable the services put in payloads (trial, enrolment, absence, badge).
  const trialPayload = {
    batchName: "Sabtu Pagi",
    startDate: "Sabtu, 7 November 2026",
    schedule: "Sab 09:00–10:30",
    studentCode: "RCR-BDG-0001",
    sessionDate: "Sabtu, 7 November 2026",
    sessionTime: "09.00 WIB",
    badgeName: "Robot Builder",
    invoiceNumber: "INV/BDG/202611/0001",
    amount: "Rp 550.000",
    dueDate: "Sabtu, 14 November 2026",
    payUrl: "https://racer.test/pay/abc",
    paidDate: "Senin, 9 November 2026",
    parentName: "Ibu Sari",
    childName: "Raka",
    courseName: "LEGO SPIKE Robotics",
    branchName: "Bandung Dago",
    branchAddress: "Jl. Juanda 100",
    trialDate: "Senin, 2 November 2026",
    trialTime: "14.00 WIB",
    manageUrl: "https://racer.test/free-trial/confirmed/abc",
    teacherFeedback: "Fokus dan kreatif",
    recommendedCourse: "LEGO SPIKE Robotics",
  };

  it.each(DEFAULT_TEMPLATES.map((t) => [`${t.event}/${t.channel}`, t] as const))(
    "%s renders with the variables the services provide",
    (_, template) => {
      expect(() => renderTemplate(template.body, trialPayload)).not.toThrow();
      if (template.subject) expect(() => renderTemplate(template.subject!, trialPayload)).not.toThrow();
    },
  );
});

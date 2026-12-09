import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { createDb, uniqueName, uniquePhone, type Db } from "./support/db";

/** Public funnel: landing form → slot picker → confirmation, plus WhatsApp jobs queued. */

let db: Db;
test.beforeAll(() => {
  db = createDb();
});
test.afterAll(async () => {
  await db.$disconnect();
});

test("a parent books a free trial from the website", async ({ page }) => {
  const phone = uniquePhone();
  const child = uniqueName("Anak");

  await page.goto("/free-trial");
  await page.getByLabel("Nama orang tua").fill("Ibu Rina");
  await page.getByLabel("Nomor WhatsApp").fill(phone);
  await page.getByLabel("Nama anak").fill(child);
  await page.getByLabel("Usia anak").fill("9");
  await page.getByRole("checkbox", { name: /Saya setuju/ }).check();
  await page.getByRole("button", { name: "Lanjut pilih jadwal trial" }).click();

  // Step 2: slot picker shows the seeded slots of the only branch.
  const times = page.getByRole("radiogroup", { name: "Pilih jam" }).getByRole("radio");
  await expect(times.first()).toBeVisible();
  await times.first().click();
  await expect(times.first()).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Konfirmasi jadwal Free Trial" }).click();

  await page.waitForURL(/\/free-trial\/confirmed\/[a-f0-9]{64}$/);
  await expect(page.getByText("Jadwal Free Trial terkonfirmasi!")).toBeVisible();
  await expect(page.getByText(child)).toBeVisible();
  await expect(page.getByText(/WIB/).first()).toBeVisible();

  // Side effects: lead moved to TRIAL_BOOKED, seat taken, confirmation + reminders queued.
  const lead = await db.lead.findFirstOrThrow({
    where: { childName: child },
    select: { status: true, consentAt: true, trialBookings: { select: { id: true, status: true, slot: { select: { bookedCount: true } } } } },
  });
  expect(lead.status).toBe("TRIAL_BOOKED");
  expect(lead.consentAt).toBeTruthy();
  expect(lead.trialBookings).toHaveLength(1);
  expect(lead.trialBookings[0]!.status).toBe("BOOKED");
  expect(lead.trialBookings[0]!.slot.bookedCount).toBeGreaterThanOrEqual(1);

  const jobs = await db.notificationJob.findMany({
    where: { entityId: lead.trialBookings[0]!.id },
    select: { event: true, channel: true, status: true },
  });
  expect(jobs).toContainEqual({ event: "TRIAL_BOOKED", channel: "WHATSAPP", status: expect.stringMatching(/QUEUED|SENT/) });
  expect(jobs.map((j) => j.event)).toEqual(expect.arrayContaining(["TRIAL_REMINDER_24H", "TRIAL_REMINDER_2H"]));
});

test("the form explains what is missing, in Indonesian", async ({ page }) => {
  await page.goto("/free-trial");
  await page.getByRole("button", { name: "Lanjut pilih jadwal trial" }).click();
  await expect(page.getByText("Nama orang tua minimal 2 huruf")).toBeVisible();
  await expect(page.getByText("Mohon setujui kebijakan privasi untuk melanjutkan")).toBeVisible();
  await expect(page.getByLabel("Nama orang tua")).toHaveAttribute("aria-invalid", "true");
  await expect(page).toHaveURL(/\/free-trial$/);
});

test("public pages have no serious accessibility violations", async ({ page }) => {
  for (const path of ["/", "/free-trial"]) {
    await page.goto(path);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${path}: ${v.id} — ${v.help}`)).toEqual([]);
  }
});

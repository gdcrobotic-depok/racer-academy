import { expect, test } from "@playwright/test";
import { signIn } from "./support/auth";
import { createDb, createLead, type Db } from "./support/db";
import { loadState, type SeedState } from "./support/state";

/** Staff sign-in (real Supabase auth) and the CRM pipeline board. */

let db: Db;
let state: SeedState;
test.beforeAll(() => {
  db = createDb();
  state = loadState();
});
test.afterAll(async () => {
  await db.$disconnect();
});

test("anonymous visitors are sent to the login page", async ({ page }) => {
  await page.goto("/crm/pipeline");
  await expect(page).toHaveURL(/\/login\?next=%2Fcrm%2Fpipeline$/);
});

test("a wrong password is rejected without revealing which part was wrong", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(state.users.manager.email);
  await page.getByLabel("Password").fill("definitely-not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  // (Not getByRole("alert"): Next's route announcer also has role=alert.)
  await expect(page.getByText("Incorrect email or password.")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("a manager drops a lead from the pipeline with a reason", async ({ page }) => {
  const lead = await createLead(db, state);
  await signIn(page, state.users.manager, "/crm/pipeline");
  await expect(page).toHaveURL(/\/crm\/pipeline$/);

  const newColumn = page.getByRole("region", { name: "New lead" });
  await expect(newColumn.getByRole("link", { name: lead.childName })).toBeVisible();

  await page.getByLabel(`Move ${lead.childName}`).selectOption("DROPPED");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Drop this lead?")).toBeVisible();
  await dialog.getByLabel("Drop reason").fill("Jadwal tidak cocok");
  await dialog.getByRole("button", { name: "Drop lead" }).click();

  await expect(page.getByRole("region", { name: "Dropped" }).getByRole("link", { name: lead.childName })).toBeVisible();
  await expect(newColumn.getByRole("link", { name: lead.childName })).toHaveCount(0);

  const saved = await db.lead.findUniqueOrThrow({
    where: { id: lead.id },
    select: { status: true, droppedReason: true, activities: { select: { type: true, toStatus: true } } },
  });
  expect(saved.status).toBe("DROPPED");
  expect(saved.droppedReason).toBe("Jadwal tidak cocok");
  expect(saved.activities).toContainEqual({ type: "STATUS_CHANGE", toStatus: "DROPPED" });
});

test("moves that need a real event are explained instead of applied", async ({ page }) => {
  const lead = await createLead(db, state);
  await signIn(page, state.users.manager, "/crm/pipeline");

  await page.getByLabel(`Move ${lead.childName}`).selectOption("TRIAL_BOOKED");
  await expect(page.getByText("Book a trial slot from the lead page.")).toBeVisible();
  await expect(page.getByRole("region", { name: "New lead" }).getByRole("link", { name: lead.childName })).toBeVisible();
  expect((await db.lead.findUniqueOrThrow({ where: { id: lead.id }, select: { status: true } })).status).toBe("NEW");
});

test("a manager cannot open the finance area", async ({ page }) => {
  await signIn(page, state.users.manager);
  const response = await page.goto("/finance");
  expect(response?.status()).toBe(404);
});

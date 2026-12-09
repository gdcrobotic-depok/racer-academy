import { devices, expect, test } from "@playwright/test";
import { signIn } from "./support/auth";
import { createDb, createSessionSoon, type Db } from "./support/db";
import { loadState, type SeedState } from "./support/state";

/**
 * Two people, two browsers: the teacher opens the session and shows the QR; the
 * parent "scans" it (opens its URL on a phone), signs in and checks the child in.
 */

let db: Db;
let state: SeedState;
test.beforeAll(() => {
  db = createDb();
  state = loadState();
});
test.afterAll(async () => {
  await db.$disconnect();
});

test("a parent checks their child in by scanning the classroom QR", async ({ browser }) => {
  const session = await createSessionSoon(db, state);

  const teacherContext = await browser.newContext();
  const teacher = await teacherContext.newPage();
  await signIn(teacher, state.users.teacher, `/teach/sessions/${session.id}`);
  await expect(teacher).toHaveURL(new RegExp(`/teach/sessions/${session.id}$`));

  await teacher.getByRole("button", { name: /Start session/ }).click();
  const qr = teacher.locator("[data-checkin-url]");
  await expect(qr).toHaveAttribute("data-checkin-url", /\/portal\/check-in\?t=/);
  await expect(qr.locator("svg")).toBeVisible();
  const checkInUrl = (await qr.getAttribute("data-checkin-url"))!;

  // The parent's phone: not signed in yet → login → straight back to the check-in.
  const parentContext = await browser.newContext({ ...devices["Pixel 7"] });
  const parent = await parentContext.newPage();
  await parent.goto(checkInUrl);
  await expect(parent).toHaveURL(/\/login\?next=%2Fportal%2Fcheck-in/);
  await parent.getByLabel("Email").fill(state.users.parent.email);
  await parent.getByLabel("Password").fill(state.users.parent.password);
  await parent.getByRole("button", { name: "Sign in" }).click();
  await parent.waitForURL(/\/portal\/check-in\?t=/);

  await expect(parent.getByText("Absensi kelas")).toBeVisible();
  await parent.getByRole("button", { name: "Hadir" }).click();
  await expect(parent.getByText(`${state.studentName} tercatat hadir`)).toBeVisible();

  const attendance = await db.attendance.findUniqueOrThrow({
    where: { sessionId_studentId: { sessionId: session.id, studentId: state.studentId } },
    select: { status: true, method: true, checkInAt: true },
  });
  expect(attendance).toMatchObject({ status: "PRESENT", method: "QR_CODE" });
  expect(attendance.checkInAt).toBeTruthy();

  // The teacher's roster picks it up and the session can be closed.
  await teacher.reload();
  const row = teacher.getByRole("radiogroup", { name: /Attendance for Raka/ });
  await expect(row.getByRole("radio", { name: "Present" })).toHaveAttribute("aria-checked", "true");
  await teacher.getByRole("button", { name: /Complete session/ }).click();
  await expect(teacher.getByText(/Session completed: 1 attended, 0 absent/)).toBeVisible();
  expect((await db.classSession.findUniqueOrThrow({ where: { id: session.id }, select: { status: true } })).status).toBe("COMPLETED");

  await teacherContext.close();
  await parentContext.close();
});

test("a forged or expired QR code is refused", async ({ page }) => {
  await signIn(page, state.users.parent, "/portal");
  await page.goto("/portal/check-in?t=not-a-real-token.signature");
  await expect(page.getByText("Absensi tidak dapat diproses")).toBeVisible();
  await expect(page.getByText(/kedaluwarsa/)).toBeVisible();
});

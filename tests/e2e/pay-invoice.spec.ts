import { expect, test } from "@playwright/test";
import { createDb, createInvoice, type Db } from "./support/db";
import { loadState, type SeedState } from "./support/state";

/** The WhatsApp pay link: method choice → (mock) hosted checkout → webhook → receipt. */

let db: Db;
let state: SeedState;
test.beforeAll(() => {
  db = createDb();
  state = loadState();
});
test.afterAll(async () => {
  await db.$disconnect();
});

test("a parent pays an invoice with QRIS and gets a receipt", async ({ page }) => {
  const invoice = await createInvoice(db, state, 150_000);

  await page.goto(`/pay/${invoice.token}`);
  await expect(page.getByText(invoice.number)).toBeVisible();
  await expect(page.getByText("Menunggu pembayaran")).toBeVisible();

  await page.getByRole("radio", { name: /QRIS/ }).click();
  await page.getByRole("button", { name: /^Bayar/ }).click();

  // Hosted checkout (mock gateway in development).
  await page.waitForURL(/\/pay\/mock\//);
  await expect(page.getByText("Mock payment gateway")).toBeVisible();
  await page.getByRole("button", { name: "Simulate successful payment" }).click();

  // Back on the pay page after the webhook was processed.
  await page.waitForURL(new RegExp(`/pay/${invoice.token}\\?status=return$`));
  await expect(page.getByText(/Tagihan ini sudah lunas/)).toBeVisible();
  await expect(page.getByText("Lunas", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Bayar/ })).toHaveCount(0);

  const receipt = await page.request.get(`/api/pay/${invoice.token}/pdf`);
  expect(receipt.ok()).toBe(true);
  expect(receipt.headers()["content-type"]).toBe("application/pdf");
  expect((await receipt.body()).subarray(0, 4).toString()).toBe("%PDF");

  const saved = await db.invoice.findUniqueOrThrow({
    where: { id: invoice.id },
    select: { status: true, amountPaid: true, payments: { select: { status: true, provider: true, method: true } } },
  });
  expect(saved.status).toBe("PAID");
  expect(Number(saved.amountPaid)).toBe(150_000);
  expect(saved.payments).toEqual([{ status: "SUCCEEDED", provider: "MOCK", method: "QRIS" }]);
  // One receipt per channel the guardian opted into (WhatsApp + email here), never more.
  const receipts = await db.notificationJob.findMany({ where: { entityId: invoice.id, event: "PAYMENT_RECEIVED" }, select: { channel: true } });
  expect(receipts.map((r) => r.channel).sort()).toEqual(["EMAIL", "WHATSAPP"]);
});

test("a failed payment leaves the invoice open to try again", async ({ page }) => {
  const invoice = await createInvoice(db, state, 90_000);

  await page.goto(`/pay/${invoice.token}`);
  await page.getByRole("radio", { name: /Virtual Account/ }).click();
  await page.getByRole("button", { name: /^Bayar/ }).click();
  await page.waitForURL(/\/pay\/mock\//);
  await page.getByRole("button", { name: "Simulate failure" }).click();

  await page.waitForURL(new RegExp(`/pay/${invoice.token}\\?status=return$`));
  await expect(page.getByText("Menunggu pembayaran")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Bayar/ })).toBeVisible();

  const payments = await db.payment.findMany({ where: { invoiceId: invoice.id }, select: { status: true } });
  expect(payments).toEqual([{ status: "FAILED" }]);
});

test("an unknown pay link is a 404", async ({ page }) => {
  const response = await page.goto(`/pay/${"0".repeat(64)}`);
  expect(response?.status()).toBe(404);
});

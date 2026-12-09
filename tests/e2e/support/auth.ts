import { expect, type Page } from "@playwright/test";
import type { E2EUser } from "./state";

/** Signs in through the real login form (Supabase password auth). */
export async function signIn(page: Page, user: E2EUser, next?: string) {
  await page.goto(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

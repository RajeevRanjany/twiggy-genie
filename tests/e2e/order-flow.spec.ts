import { expect, test, type Page } from "@playwright/test";

async function signUpAndOnboard(page: Page): Promise<void> {
  await page.goto("/signup");
  await page.getByLabel("Email").fill(`e2e-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`);
  await page.getByLabel("Password").fill("a strong password");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel("Vegetarian", { exact: true }).check();
  await page.getByLabel("Peanut").check();
  await page.getByLabel("City").selectOption("Bengaluru");
  await page.getByLabel("Delivery address").fill("12 MG Road");
  await page.getByRole("button", { name: "Start ordering" }).click();
  await expect(page).toHaveURL(/\/chat$/);
}

test("sign up, review the cart in chat, confirm, and track live", async ({ page }) => {
  await signUpAndOnboard(page);
  await expect(page.getByRole("heading", { name: "What are you craving?" })).toBeVisible();

  const blocked = await page.request.post("/api/cart", { data: { dish_id: "D0010" }, headers: { origin: new URL(page.url()).origin } });
  expect(blocked.status()).toBe(422);
  const added = await page.request.post("/api/cart", { data: { dish_id: "D0001", quantity: 1 }, headers: { origin: new URL(page.url()).origin } });
  expect(added.ok()).toBe(true);
  await page.reload();

  const cart = page.getByRole("complementary", { name: "Cart" });
  await expect(cart.getByText("Mysore Masala Dosa")).toBeVisible();
  await cart.getByRole("button", { name: "Add one Mysore Masala Dosa" }).click();
  await expect(cart.getByText("₹686", { exact: true })).toBeVisible();
  await expect(cart.getByText("Total ₹686 is above your usual budget of ₹500.")).toBeVisible();

  await cart.getByRole("button", { name: "Review order" }).click();
  const preview = page.getByRole("region", { name: "Order preview" });
  await expect(preview.getByText("2 × Mysore Masala Dosa")).toBeVisible();
  await expect(preview.getByText("Checked against your profile: veg diet, peanut.")).toBeVisible();
  await expect(preview.getByText("Deliver to 12 MG Road")).toBeVisible();
  await expect(preview.getByText("above your usual budget")).toBeVisible();

  await preview.getByRole("button", { name: "Confirm order" }).click();
  await expect(page.getByText(/Order placed with Chaat Hub 1: ₹686/)).toBeVisible();
  const timeline = page.getByRole("region", { name: "Order status" });
  await expect(timeline).toBeVisible();
  await expect(timeline.locator("li.done", { hasText: "Delivered" })).toBeVisible({ timeout: 30_000 });

  await page.getByRole("link", { name: "Orders" }).click();
  await expect(page).toHaveURL(/\/orders$/);
  await expect(page.getByRole("heading", { name: "Your orders" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Chaat Hub 1.*₹686 · delivered/ })).toBeVisible();
});

test("chat with Genie using the live model", async ({ page }) => {
  test.skip(!process.env.GOOGLE_GENERATIVE_AI_API_KEY, "needs GOOGLE_GENERATIVE_AI_API_KEY");
  await signUpAndOnboard(page);
  await page.getByLabel("Message Genie").fill("a masala dosa please");
  await page.getByRole("button", { name: "Send" }).click();
  const preview = page.getByRole("region", { name: "Order preview" });
  await expect(preview).toBeVisible({ timeout: 60_000 });
  await preview.getByRole("button", { name: "Confirm order" }).click();
  await expect(page.getByRole("region", { name: "Order status" })).toBeVisible({ timeout: 30_000 });
});

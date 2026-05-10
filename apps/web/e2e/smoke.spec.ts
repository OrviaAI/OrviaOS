import { expect, test } from "@playwright/test";

test.describe("marketing shell", () => {
  test("home page renders hero instructions", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByAltText("Next.js logo")).toBeVisible();
  });

  test("onboarding route loads checklist copy", async ({ page }) => {
    await page.goto("/onboarding", { waitUntil: "domcontentloaded" });
    await expect(page.locator("h1")).toContainText(/Get started/i);
  });

  test("staff pickup route renders", async ({ page }) => {
    await page.goto("/staff/pickup", { waitUntil: "domcontentloaded" });
    await expect(page.locator("h1")).toContainText(/Pickup queue/i);
  });
});

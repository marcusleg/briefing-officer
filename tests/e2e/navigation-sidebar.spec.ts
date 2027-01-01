import { expect, test } from "./fixtures";
[
  {
    linkText: "Read Later",
    expectedUrl: "/feed/read-later",
  },
  {
    linkText: "History",
    expectedUrl: "/feed/history",
  },
  {
    linkText: "Starred",
    expectedUrl: "/feed/starred",
  },
  {
    linkText: "Filtered",
    expectedUrl: "/feed/filtered",
  },
  {
    linkText: "Manage Feeds",
    expectedUrl: "/feed/manage",
  },
].forEach(({ linkText, expectedUrl }) => {
  test(`navigation item ${linkText}`, async ({ page }) => {
    await page.goto("/feed");

    // Not a bare text locator: "Filtered" is also in a dashboard chart's title.
    await page.getByRole("link", { name: linkText }).click();

    await expect(page).toHaveURL(expectedUrl);

    await expect(page.locator("h2", { hasText: linkText })).toBeVisible();
  });
});

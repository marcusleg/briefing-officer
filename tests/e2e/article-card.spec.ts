import prisma from "@/lib/prismaClient";
import { expect, test } from "./fixtures";

/**
 * Regression test for the article card overflowing the viewport on mobile.
 *
 * Reported symptom: on a phone the whole article card renders wider than the
 * screen, so every line (title and body) is clipped at the right edge and the
 * page scrolls horizontally. The bug does not manifest on desktop because the
 * wider screen hides the overflow.
 *
 * Root cause: AI-generated leads can contain non-breaking spaces (e.g. around a
 * comma-separated list of function names). With non-breaking spaces that whole
 * run becomes a single, very wide, otherwise-unbreakable token. The description
 * paragraph could not break it, so its intrinsic min-content grew far past the
 * viewport and dragged the card (and the surrounding flex layout) past the
 * screen edge.
 *
 * ` ` below is a NARROW NO-BREAK SPACE, reproducing the leads seen in
 * production. The fix (`wrap-anywhere` / overflow-wrap: anywhere on the
 * description) lets the run break so the card stays within the viewport.
 */

const NNBSP = " "; // narrow no-break space, as emitted by the AI lead
const LEAD_WITH_NONBREAKING_RUN =
  "Linux kernel version 7.2 removes the strncpy() API after six years of " +
  "effort and roughly 362 patches. The change eliminates all remaining uses " +
  "of strncpy in the kernel, addressing long-standing bugs linked to its " +
  "unintuitive null-termination semantics and performance overhead from " +
  "unnecessary zero-filling. Developers are now directed to use alternatives " +
  "such as " +
  `strscpy(),${NNBSP}strscpy_pad(),${NNBSP}strtomem_pad(),${NNBSP}` +
  `memcpy_and_pad()${NNBSP}or${NNBSP}memcpy()` +
  " for safe and efficient copying. The removal marks a major code-base cleanup.";

test.describe("article card", () => {
  test.describe("mobile", () => {
    // A common phone viewport (iPhone 12/13/14 width) — the bug is visible here.
    test.use({ viewport: { width: 390, height: 844 } });

    test("does not overflow the viewport", async ({ page }) => {
      const { feed, article } = await createArticle(
        test.info().parallelIndex,
        "overflow",
        "UNREAD",
      );

      await page.goto(`/feed/${feed.id}`);

      const card = page.locator('[data-slot="card"]').first();
      await expect(card).toBeVisible();
      await expect(card).toContainText("memcpy");

      const viewportWidth = page.viewportSize()!.width;

      // The card must not extend past the right edge of the viewport.
      const box = await card.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x + box!.width).toBeLessThanOrEqual(viewportWidth + 1);

      // And the page must not be horizontally scrollable.
      const horizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(horizontalOverflow).toBeLessThanOrEqual(0);

      // Cleanup so re-runs stay deterministic.
      await prisma.article.delete({ where: { id: article.id } });
    });
  });

  test.describe("footer buttons on narrow phones", () => {
    for (const width of [320, 344, 360, 375, 389]) {
      for (const [status, label] of [
        ["UNREAD", "Dismiss"],
        ["DISMISSED", "Restore"],
      ] as const) {
        test(`${label} fits at ${width} px`, async ({ page }) => {
          await page.setViewportSize({ width, height: 844 });
          const { feed, article } = await createArticle(
            test.info().parallelIndex,
            `footer-${width}-${status}`,
            status,
          );

          await page.goto(
            `/feed/${feed.id}${status === "UNREAD" ? "" : "?show=dismissed"}`,
          );

          const card = page.locator('[data-slot="card"]').first();
          await expect(card).toBeVisible();

          // The labeled row: Dismiss or Restore, Summarize and Read.
          const buttons = [
            card.getByRole("button", { name: label }),
            card.getByRole("link", { name: "Text summary" }),
            card.getByRole("link", { name: "Read", exact: true }),
          ];
          const boxes = [];
          for (const button of buttons) {
            await expect(button).toBeVisible();
            await expect(button.locator("svg")).toBeHidden();
            boxes.push((await button.boundingBox())!);
          }

          // All three share one row.
          for (const box of boxes) {
            expect(box.y).toBeCloseTo(boxes[0].y, 0);
          }

          // Every button lies within the footer's padding.
          const footer = card.locator('[data-slot="card-footer"]');
          const footerBox = (await footer.boundingBox())!;
          const footerPadding = await footer.evaluate((element) => {
            const style = getComputedStyle(element);
            return {
              left: parseFloat(style.paddingLeft),
              right: parseFloat(style.paddingRight),
            };
          });
          for (const box of boxes) {
            expect(box.x).toBeGreaterThanOrEqual(
              footerBox.x + footerPadding.left - 1,
            );
            expect(box.x + box.width).toBeLessThanOrEqual(
              footerBox.x + footerBox.width - footerPadding.right + 1,
            );
          }

          // `window.innerWidth` grows with an overflowing page in mobile
          // emulation, so compare against the configured viewport width.
          const { scrollWidth, clientWidth } = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
          }));
          expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
          expect(scrollWidth).toBeLessThanOrEqual(width);

          await prisma.article.delete({ where: { id: article.id } });
        });
      }
    }
  });
});

async function createArticle(
  workerId: number,
  name: string,
  status: "UNREAD" | "DISMISSED",
) {
  const user = await prisma.user.findFirstOrThrow({
    where: { email: `e2e-worker-${workerId}@example.com` },
  });

  const feedLink = `https://example.com/${name}-feed-${workerId}`;
  const feed = await prisma.feed.upsert({
    where: { userId_link: { userId: user.id, link: feedLink } },
    create: {
      userId: user.id,
      title: "Footer Feed",
      link: feedLink,
      lastFetched: new Date(),
    },
    update: {},
  });

  const articleLink = `https://example.com/${name}-article-${workerId}`;
  await prisma.article.deleteMany({
    where: { userId: user.id, feedId: feed.id, link: articleLink },
  });
  const article = await prisma.article.create({
    data: {
      userId: user.id,
      feedId: feed.id,
      status,
      title: "Linux kernel 7.2 removes the strncpy() API",
      link: articleLink,
      publicationDate: new Date(),
      scrape: {
        create: {
          textContent: LEAD_WITH_NONBREAKING_RUN,
          author: "Test Author",
        },
      },
      lead: { create: { text: LEAD_WITH_NONBREAKING_RUN } },
    },
  });

  return { feed, article };
}

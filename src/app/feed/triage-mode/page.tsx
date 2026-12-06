import TriageCards from "@/app/feed/triage-mode/triage-cards";
import TopNavigation from "@/components/navigation/top-navigation";
import prisma from "@/lib/prismaClient";
import {
  type ArticleScope,
  listArticles,
} from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";
import { notFound } from "next/navigation";

interface TriageModeProps {
  searchParams: Promise<{ feed?: string; category?: string }>;
}

/** A positive integer id from the URL, or undefined for anything else. */
const idOf = (value: string | undefined) =>
  value && /^\d+$/.test(value) ? Number(value) : undefined;

/**
 * The page's scope and its breadcrumb entry: one feed, one category, or every
 * feed. A feed or category that is not the reader's is not found.
 */
const scopeOf = async (
  userId: string,
  { feed, category }: Awaited<TriageModeProps["searchParams"]>,
): Promise<{
  scope?: ArticleScope;
  segment?: { name: string; href: string };
}> => {
  if (feed !== undefined) {
    const feedId = idOf(feed);
    const found =
      feedId !== undefined &&
      (await prisma.feed.findUnique({ where: { id: feedId, userId } }));
    if (!found) notFound();
    return {
      scope: { feedId: found.id },
      segment: { name: found.title, href: `/feed/${found.id}` },
    };
  }

  if (category !== undefined) {
    const categoryId = idOf(category);
    const found =
      categoryId !== undefined &&
      (await prisma.feedCategory.findUnique({
        where: { id: categoryId, userId },
      }));
    if (!found) notFound();
    return {
      scope: { categoryId: found.id },
      segment: { name: found.name, href: `/feed/category/${found.id}` },
    };
  }

  return {};
};

const TriageMode = async ({ searchParams }: TriageModeProps) => {
  const userId = await getUserId();
  const { scope, segment } = await scopeOf(userId, await searchParams);
  const { articles } = await listArticles(userId, "unread", { scope });

  return (
    // Clips the cards flying off, so they never scroll the page; tall enough
    // that a card dropping down leaves through the bottom of the screen.
    <div className="flex min-h-[calc(100dvh-2rem)] flex-col gap-4 overflow-clip">
      <TopNavigation
        segments={[
          { name: "Feeds", href: "/feed" },
          ...(segment ? [segment] : []),
        ]}
        page="Triage Mode"
      />

      <TriageCards articles={articles} />
    </div>
  );
};

export default TriageMode;

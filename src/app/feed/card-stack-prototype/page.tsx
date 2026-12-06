// PROTOTYPE (#928): three variants of the Card Stack's swipes, switchable via
// `?variant=card` (the list's ArticleCard), `footer|below|split` (button designs on variant A2)
// or `A2|A|B|C` (swipe variants), on a throwaway route. Triage is in memory only: no
// article's status changes. Lives on the `prototype/card-stack` branch.

import CardStackPrototype from "@/app/feed/card-stack-prototype/card-stack-prototype";
import type { StackArticle } from "@/app/feed/card-stack-prototype/shared";
import TopNavigation from "@/components/navigation/top-navigation";
import { auth } from "@/lib/auth";
import prisma from "@/lib/prismaClient";
import { listedArticleInclude } from "@/lib/repository/articleRepository";
import { headers } from "next/headers";
import readingTime from "reading-time";

const CardStackPrototypePage = async ({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;

  const { variant, feed, category } = await searchParams;
  const scope =
    typeof feed === "string"
      ? { feedId: Number(feed) }
      : typeof category === "string"
        ? { feed: { feedCategoryId: Number(category) } }
        : {};

  const rows = await prisma.article.findMany({
    where: { userId: session.user.id, status: "UNREAD", ...scope },
    orderBy: { publicationDate: "desc" },
    include: {
      lead: true,
      scrape: true,
      feed: { include: { icon: { select: { feedId: true } } } },
    },
  });

  const listed = await prisma.article.findMany({
    where: { userId: session.user.id, status: "UNREAD", ...scope },
    orderBy: { publicationDate: "desc" },
    include: listedArticleInclude,
  });

  const articles: StackArticle[] = rows.map((row) => ({
    id: row.id,
    title: row.title,
    link: row.link,
    feedId: row.feedId,
    feedTitle: row.feed.title,
    hasIcon: row.feed.icon !== null,
    iconCheckedAt: row.feed.iconCheckedAt?.getTime() ?? null,
    publishedAt: row.publicationDate.getTime(),
    lead: row.lead?.text ?? null,
    readingTime: row.scrape?.textContent
      ? readingTime(row.scrape.textContent).text
      : null,
  }));

  return (
    <div className="flex min-h-[calc(100dvh-2rem)] flex-col gap-4 overflow-clip">
      <TopNavigation
        segments={[{ name: "Feeds", href: "/feed" }]}
        page="Card Stack (prototype)"
      />
      <CardStackPrototype
        articles={articles}
        listed={listed}
        variant={typeof variant === "string" ? variant : "card"}
      />
    </div>
  );
};

export default CardStackPrototypePage;

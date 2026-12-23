import DismissOlderButton from "@/app/feed/dismiss-older-button";
import FeedTitle from "@/app/feed/feed-title";
import NoUnreadArticles from "@/app/feed/no-unread-articles";
import ReadLaterHeading from "@/app/feed/read-later-heading";
import RefreshButton from "@/app/feed/refresh-button";
import SectionHeading from "@/app/feed/section-heading";
import ArticleList from "@/components/article/article-list";
import TopNavigation from "@/components/navigation/top-navigation";
import prisma from "@/lib/prismaClient";
import { listArticles } from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";
import { notFound } from "next/navigation";

interface FeedCategoryProps {
  params: Promise<{ categoryId: string }>;
}

const FeedCategory = async ({ params }: FeedCategoryProps) => {
  const categoryId = parseInt((await params).categoryId);

  const userId = await getUserId();

  const category = await prisma.feedCategory.findUnique({
    where: {
      id: categoryId,
      userId,
    },
  });

  if (!category) {
    return notFound();
  }

  const { articles } = await listArticles(userId, "inbox", {
    scope: { categoryId },
  });
  const unreadCount = articles.filter(
    (article) => article.status === "UNREAD",
  ).length;
  const readLaterCount = articles.length - unreadCount;

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation
        segments={[{ name: "Feeds", href: "/feed" }]}
        page={category.name}
      />

      <div className="flex flex-col gap-2 xl:flex-row">
        <FeedTitle title={category.name} />

        <div className="grow" />

        <div className="flex flex-row flex-wrap items-center gap-2">
          <DismissOlderButton
            disabled={unreadCount === 0}
            scope={{ categoryId }}
          />
          <RefreshButton scope={{ categoryId }} />
        </div>
      </div>

      <SectionHeading
        title="Unread"
        count={unreadCount > 0 ? unreadCount : undefined}
      />

      {unreadCount === 0 && (
        <NoUnreadArticles readLaterCount={readLaterCount} />
      )}

      {articles.length > 0 && (
        <ArticleList
          articles={articles}
          readLaterHeading={<ReadLaterHeading count={readLaterCount} />}
        />
      )}
    </div>
  );
};

export default FeedCategory;

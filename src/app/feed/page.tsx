import Dashboard from "@/app/feed/dashboard";
import FeedTitle from "@/app/feed/feed-title";
import NoFeedsMessage from "@/app/feed/no-feeds-message";
import NoUnreadArticles from "@/app/feed/no-unread-articles";
import ReadLaterHeading from "@/app/feed/read-later-heading";
import RefreshAllFeedsButton from "@/app/feed/refresh-all-feeds-button";
import SectionHeading from "@/app/feed/section-heading";
import ArticleList from "@/components/article/article-list";
import TopNavigation from "@/components/navigation/top-navigation";
import prisma from "@/lib/prismaClient";
import { listArticles } from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";

const MyFeeds = async () => {
  const userId = await getUserId();

  const feedCount = await prisma.feed.count({
    where: { userId },
  });
  if (feedCount === 0) {
    return (
      <div className="flex flex-col gap-4">
        <TopNavigation page="Feeds" />

        <NoFeedsMessage />
      </div>
    );
  }

  const { lastFetched } = await prisma.feed.findFirstOrThrow({
    select: { lastFetched: true },
    where: { userId },
    orderBy: { lastFetched: "desc" },
  });

  const { articles } = await listArticles(userId, "inbox");
  const unreadCount = articles.filter(
    (article) => article.status === "UNREAD",
  ).length;
  const readLaterCount = articles.length - unreadCount;

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation page="Feeds" />

      <Dashboard />

      <div className="flex flex-col gap-2 xl:flex-row">
        <FeedTitle title="All Feeds" lastUpdated={lastFetched} />

        <div className="grow" />

        <div className="flex flex-row items-center gap-2">
          <RefreshAllFeedsButton />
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

export default MyFeeds;

import Dashboard from "@/app/feed/dashboard";
import FeedTitle from "@/app/feed/feed-title";
import NoFeedsMessage from "@/app/feed/no-feeds-message";
import NoUnreadArticles from "@/app/feed/no-unread-articles";
import ReadLaterHeading from "@/app/feed/read-later-heading";
import RefreshAllFeedsButton from "@/app/feed/refresh-all-feeds-button";
import TriageModeButton from "@/app/feed/triage-mode/triage-mode-button";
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
    return <NoFeedsMessage />;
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

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation page="Feeds" />

      <Dashboard />

      <div className="flex flex-col items-center gap-2 xl:flex-row">
        {unreadCount > 0 && (
          <FeedTitle
            title="Your Latest Reads"
            articleCount={unreadCount}
            lastUpdated={lastFetched}
          />
        )}

        <div className="grow" />

        <div className="flex flex-row flex-wrap items-center gap-2">
          <RefreshAllFeedsButton />
          <TriageModeButton />
        </div>
      </div>

      {unreadCount === 0 && <NoUnreadArticles />}

      {articles.length > 0 && (
        <ArticleList
          articles={articles}
          readLaterHeading={<ReadLaterHeading />}
        />
      )}
    </div>
  );
};

export default MyFeeds;

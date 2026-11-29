import DeleteFeedButton from "@/app/feed/[feedId]/delete-feed-button";
import DismissOlderButton from "@/app/feed/[feedId]/dismiss-older-button";
import EditFeedButton from "@/app/feed/[feedId]/edit-feed-button";
import FeedViewButton from "@/app/feed/[feedId]/feed-view-button";
import { feedViewFor } from "@/app/feed/[feedId]/feed-views";
import NoDismissedArticles from "@/app/feed/[feedId]/no-dismissed-articles";
import NoFilteredArticles from "@/app/feed/[feedId]/no-filtered-articles";
import NoReadLaterArticles from "@/app/feed/[feedId]/no-read-later-articles";
import NoUnreadArticles from "@/app/feed/[feedId]/no-unread-articles";
import RefreshFeedButton from "@/app/feed/[feedId]/refresh-feed-button";
import FeedTitle from "@/app/feed/feed-title";
import ReadLaterHeading from "@/app/feed/read-later-heading";
import ArticleList from "@/components/article/article-list";
import TopNavigation from "@/components/navigation/top-navigation";
import prisma from "@/lib/prismaClient";
import { listArticles } from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";
import { notFound } from "next/navigation";

interface FeedByIdProps {
  params: Promise<{ feedId: string }>;
  searchParams: Promise<{ show?: string }>;
}

const FeedById = async (props: FeedByIdProps) => {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const feedId = parseInt(params.feedId);
  const view = feedViewFor(searchParams.show);

  const userId = await getUserId();

  const feed = await prisma.feed.findUnique({
    where: { id: feedId, userId },
  });
  if (!feed) {
    notFound();
  }

  const articles = await listArticles(userId, view, { feedId });

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation
        segments={[{ name: "Feeds", href: "/feed" }]}
        page={feed.title}
      />

      <div className="flex flex-col gap-2 xl:flex-row">
        <FeedTitle
          title={feed.title}
          articleCount={articles.length}
          lastUpdated={feed.lastFetched}
        />

        <div className="grow" />

        <div className="flex flex-row flex-wrap items-center gap-2">
          <FeedViewButton />
          <RefreshFeedButton feedId={feedId} />
          <DismissOlderButton
            disabled={view === "filtered" || articles.length === 0}
            feedId={feedId}
          />
          <EditFeedButton feed={feed} />
          <DeleteFeedButton feed={feed} />
        </div>
      </div>

      <div className="flex flex-col gap-4">
        {articles.length > 0 ? (
          <ArticleList
            key={view}
            articles={articles}
            readLaterHeading={
              view === "inbox" && <ReadLaterHeading articles={articles} />
            }
          />
        ) : view === "readLater" ? (
          <NoReadLaterArticles feed={feed} />
        ) : view === "history" ? (
          <NoDismissedArticles feed={feed} />
        ) : view === "filtered" ? (
          <NoFilteredArticles feed={feed} />
        ) : (
          <NoUnreadArticles feed={feed} />
        )}
      </div>
    </div>
  );
};

export default FeedById;

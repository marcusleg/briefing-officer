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
import ArticlePager from "@/components/article/article-pager";
import PrototypeHeading from "@/components/feed-management-prototype/heading";
import TopNavigation from "@/components/navigation/top-navigation";
import prisma from "@/lib/prismaClient";
import {
  listArticles,
  type PageRequest,
} from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";
import { notFound } from "next/navigation";

interface FeedByIdProps {
  params: Promise<{ feedId: string }>;
  searchParams: Promise<{ show?: string } & PageRequest>;
}

const FeedById = async (props: FeedByIdProps) => {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const feedId = parseInt(params.feedId);
  const { show, ...page } = searchParams;
  const view = feedViewFor(show);

  const userId = await getUserId();

  const feed = await prisma.feed.findUnique({
    where: { id: feedId, userId },
  });
  if (!feed) {
    notFound();
  }

  const { articles, total, older, newer } = await listArticles(userId, view, {
    scope: { feedId },
    page,
  });

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation
        segments={[{ name: "Feeds", href: "/feed" }]}
        page={feed.title}
      />

      <PrototypeHeading
        feed={feed}
        articleCount={total}
        today={
          <div className="flex flex-col gap-2 xl:flex-row">
            <FeedTitle
              title={feed.title}
              articleCount={total}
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
        }
      />

      <div className="flex flex-col gap-4">
        {articles.length > 0 ? (
          <>
            <ArticleList
              key={`${view} ${JSON.stringify(page)}`}
              articles={articles}
              readLaterHeading={view === "inbox" && <ReadLaterHeading />}
            />
            <ArticlePager older={older} newer={newer} />
          </>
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

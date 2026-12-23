import FeedViewButton from "@/app/feed/[feedId]/feed-view-button";
import { feedViewFor, feedViewOptions } from "@/app/feed/[feedId]/feed-views";
import NoDismissedArticles from "@/app/feed/[feedId]/no-dismissed-articles";
import NoFilteredArticles from "@/app/feed/[feedId]/no-filtered-articles";
import NoReadLaterArticles from "@/app/feed/[feedId]/no-read-later-articles";
import NoUnreadArticles from "@/app/feed/[feedId]/no-unread-articles";
import ArticleView from "@/app/feed/article-view";
import DismissOlderButton from "@/app/feed/dismiss-older-button";
import FeedTitle from "@/app/feed/feed-title";
import RefreshButton from "@/app/feed/refresh-button";
import SectionHeading from "@/app/feed/section-heading";
import ArticleList from "@/components/article/article-list";
import ArticlePager from "@/components/article/article-pager";
import TopNavigation from "@/components/navigation/top-navigation";
import type { Feed } from "@/generated/prisma/client";
import prisma from "@/lib/prismaClient";
import {
  countArticles,
  listArticles,
  type ArticleView as ArticleViewName,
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

  // Dismiss older acts on unread articles, so only the views that list them
  // offer it.
  const canDismiss =
    (view === "inbox" || view === "all") &&
    (await countArticles(userId, "unread", { feedId })) > 0;

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation
        segments={[{ name: "Feeds", href: "/feed" }]}
        page={feed.title}
      />

      <div className="flex flex-col gap-2 xl:flex-row">
        <FeedTitle title={feed.title} lastUpdated={feed.lastFetched} />

        <div className="grow" />

        <div className="flex flex-row flex-wrap items-center gap-2">
          <FeedViewButton />
          <DismissOlderButton disabled={!canDismiss} scope={{ feedId }} />
          <RefreshButton scope={{ feedId }} />
        </div>
      </div>

      {view === "inbox" ? (
        <ArticleView view={view} scope={{ feedId }} page={page} />
      ) : (
        <FeedViewArticles feed={feed} view={view} page={page} />
      )}
    </div>
  );
};

interface FeedViewArticlesProps {
  feed: Feed;
  view: Exclude<ArticleViewName, "inbox">;
  page: PageRequest;
}

/** The list part of the feed's page in a view other than the inbox. */
const FeedViewArticles = async ({
  feed,
  view,
  page,
}: FeedViewArticlesProps) => {
  const userId = await getUserId();

  const { articles, total, older, newer } = await listArticles(userId, view, {
    scope: { feedId: feed.id },
    page,
  });
  const viewLabel = feedViewOptions.find(
    (option) => option.view === view,
  )?.label;

  return (
    <div className="flex flex-col gap-4">
      {viewLabel && (
        <SectionHeading
          title={viewLabel}
          count={total > 0 ? total : undefined}
        />
      )}
      {articles.length > 0 ? (
        <>
          <ArticleList
            key={`${view} ${JSON.stringify(page)}`}
            articles={articles}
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
  );
};

export default FeedById;

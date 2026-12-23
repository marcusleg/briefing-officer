import FeedViewButton from "@/app/feed/[feedId]/feed-view-button";
import { feedViewFor } from "@/app/feed/[feedId]/feed-views";
import ArticleView from "@/app/feed/article-view";
import DismissOlderButton from "@/app/feed/dismiss-older-button";
import FeedTitle from "@/app/feed/feed-title";
import RefreshButton from "@/app/feed/refresh-button";
import TopNavigation from "@/components/navigation/top-navigation";
import prisma from "@/lib/prismaClient";
import {
  countArticles,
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

      <ArticleView view={view} scope={{ feedId }} page={page} />
    </div>
  );
};

export default FeedById;

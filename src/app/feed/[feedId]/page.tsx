import DeleteFeedButton from "@/app/feed/[feedId]/delete-feed-button";
import DismissOlderButton from "@/app/feed/[feedId]/dismiss-older-button";
import EditFeedButton from "@/app/feed/[feedId]/edit-feed-button";
import FeedViewButton from "@/app/feed/[feedId]/feed-view-button";
import NoFilteredArticles from "@/app/feed/[feedId]/no-filtered-articles";
import NoUnreadArticles from "@/app/feed/[feedId]/no-unread-articles";
import RefreshFeedButton from "@/app/feed/[feedId]/refresh-feed-button";
import FeedTitle from "@/app/feed/feed-title";
import ArticleList from "@/components/article/article-list";
import TopNavigation from "@/components/navigation/top-navigation";
import prisma from "@/lib/prismaClient";
import { listedArticleInclude } from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";
import { notFound } from "next/navigation";

interface FeedByIdProps {
  params: Promise<{ feedId: string }>;
  searchParams: Promise<{ show: "all" | "unread" | "filtered" }>;
}

const FeedById = async (props: FeedByIdProps) => {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const feedId = parseInt(params.feedId);
  const showSearchParam = searchParams["show"] || "unread";

  const userId = await getUserId();

  const feed = await prisma.feed.findUnique({
    where: { id: feedId, userId },
  });
  if (!feed) {
    notFound();
  }

  const articles = await prisma.article.findMany({
    include: listedArticleInclude,
    where: {
      feedId: feedId,
      status:
        showSearchParam === "all"
          ? { in: ["UNREAD", "DISMISSED"] }
          : showSearchParam === "filtered"
            ? "FILTERED"
            : "UNREAD",
      userId,
    },
    orderBy: { publicationDate: "desc" },
  });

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
            disabled={showSearchParam === "filtered" || articles.length === 0}
            feedId={feedId}
          />
          <EditFeedButton feed={feed} />
          <DeleteFeedButton feed={feed} />
        </div>
      </div>

      <div className="flex flex-col gap-4">
        {articles.length > 0 ? (
          <ArticleList key={showSearchParam} articles={articles} />
        ) : showSearchParam === "filtered" ? (
          <NoFilteredArticles feed={feed} />
        ) : (
          <NoUnreadArticles feed={feed} />
        )}
      </div>
    </div>
  );
};

export default FeedById;

import ArticleView from "@/app/feed/article-view";
import Dashboard from "@/app/feed/dashboard";
import FeedTitle from "@/app/feed/feed-title";
import NoFeedsMessage from "@/app/feed/no-feeds-message";
import RefreshAllFeedsButton from "@/app/feed/refresh-all-feeds-button";
import TopNavigation from "@/components/navigation/top-navigation";
import { getLastFetched } from "@/lib/repository/feedRepository";
import { getUserId } from "@/lib/repository/userRepository";

const MyFeeds = async () => {
  const lastFetched = await getLastFetched(await getUserId());
  if (!lastFetched) {
    return (
      <div className="flex flex-col gap-4">
        <TopNavigation page="Feeds" />

        <NoFeedsMessage />
      </div>
    );
  }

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

      <ArticleView view="inbox" />
    </div>
  );
};

export default MyFeeds;

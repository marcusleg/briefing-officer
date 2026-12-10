import DeleteCategoryButton from "@/app/feed/manage/delete-category-button";
import DeleteFeedButton from "@/app/feed/manage/delete-feed-button";
import EditCategoryButton from "@/app/feed/manage/edit-category-button";
import EditFeedButton from "@/app/feed/manage/edit-feed-button";
import ManageFeedsActions from "@/app/feed/manage/manage-feeds-actions";
import NothingToManage from "@/app/feed/manage/nothing-to-manage";
import FeedIcon from "@/components/navigation/feed-icon";
import TopNavigation from "@/components/navigation/top-navigation";
import { listFeedsByCategory } from "@/lib/repository/feedRepository";
import { getUserId } from "@/lib/repository/userRepository";
import Link from "next/link";

const ManageFeeds = async () => {
  const groups = await listFeedsByCategory(await getUserId());

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation
        segments={[{ name: "Feeds", href: "/feed" }]}
        page="Manage Feeds"
      />

      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <div className="flex flex-col gap-3">
          <h2 className="text-3xl font-bold tracking-tight">Manage Feeds</h2>
          <ManageFeedsActions />
        </div>

        {groups.length === 0 && <NothingToManage />}

        {groups.map(({ category, feeds }) => (
          <section key={category?.id ?? "uncategorized"}>
            <div className="flex min-h-9 items-center gap-3 border-x border-transparent pr-1 pl-3">
              <h3 className="min-w-0 grow truncate font-semibold">
                {category?.name ?? "Uncategorized"}
              </h3>
              {category && (
                <div className="flex shrink-0">
                  <EditCategoryButton category={category} />
                  <DeleteCategoryButton category={category} />
                </div>
              )}
            </div>

            {feeds.length === 0 ? (
              <p className="text-muted-foreground rounded-md border p-3 text-sm">
                No feeds
              </p>
            ) : (
              <ul className="divide-y rounded-md border">
                {feeds.map(({ icon, ...feed }) => (
                  <li
                    key={feed.id}
                    className="flex items-center gap-3 py-2 pr-1 pl-3"
                  >
                    <FeedIcon
                      feedId={feed.id}
                      iconCheckedAt={feed.iconCheckedAt}
                      hasIcon={icon !== null}
                      paused={!feed.autoRefresh}
                    />
                    <div className="min-w-0 grow">
                      <Link
                        className="block truncate text-sm font-medium hover:underline"
                        href={`/feed/${feed.id}`}
                      >
                        {feed.title}
                      </Link>
                      <p className="text-muted-foreground truncate text-xs">
                        {!feed.autoRefresh && "Paused • "}
                        {feed.link}
                      </p>
                    </div>
                    <div className="flex shrink-0">
                      <EditFeedButton feed={feed} />
                      <DeleteFeedButton feed={feed} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  );
};

export default ManageFeeds;

// PROTOTYPE for #949, throwaway: the Manage Feeds page of the "manage" variant.

import { ManageRowActions } from "@/components/feed-management-prototype/heading";
import ManageActions from "@/components/feed-management-prototype/manage-actions";
import FeedIcon from "@/components/navigation/feed-icon";
import TopNavigation from "@/components/navigation/top-navigation";
import prisma from "@/lib/prismaClient";
import { getUserId } from "@/lib/repository/userRepository";
import Link from "next/link";

const ManageFeedsPrototype = async () => {
  const userId = await getUserId();
  const categories = await prisma.feedCategory.findMany({
    where: { userId },
    orderBy: { name: "asc" },
  });
  const feeds = await prisma.feed.findMany({
    where: { userId },
    orderBy: { title: "asc" },
    include: { icon: { select: { feedId: true } } },
  });
  const groups = [
    ...categories.map((category) => ({
      category,
      feeds: feeds.filter((feed) => feed.feedCategoryId === category.id),
    })),
    {
      category: undefined,
      feeds: feeds.filter((feed) => feed.feedCategoryId === null),
    },
  ].filter((group) => group.category || group.feeds.length > 0);

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation
        segments={[{ name: "Feeds", href: "/feed" }]}
        page="Manage Feeds"
      />
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <div className="flex flex-col gap-3">
          <h2 className="text-3xl font-bold tracking-tight">Manage Feeds</h2>
          <ManageActions />
        </div>

        {groups.map(({ category, feeds }) => (
          <section key={category?.id ?? "none"}>
            <div className="flex min-h-9 items-center rounded-md pr-1 pl-3">
              <h3 className="grow font-semibold">
                {category?.name ?? "Uncategorized"}
              </h3>
              {category && <ManageRowActions category={category} />}
            </div>
            <ul className="divide-y rounded-md border">
              {feeds.map(({ icon, ...feed }) => (
                <li
                  className="flex items-center gap-3 py-2 pr-1 pl-3 [&>svg]:size-4"
                  key={feed.id}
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
                  <ManageRowActions feed={feed} />
                </li>
              ))}
              {feeds.length === 0 && (
                <li className="text-muted-foreground p-3 text-sm">No feeds</li>
              )}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
};

export default ManageFeedsPrototype;

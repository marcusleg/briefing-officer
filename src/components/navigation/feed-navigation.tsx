import AddNavActions from "@/components/navigation/add-nav-actions";
import AppSidebarMenuButton from "@/components/navigation/app-sidebar-menu-button";
import FeedIcon from "@/components/navigation/feed-icon";
import { Badge } from "@/components/ui/badge";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenuItem,
  SidebarSeparator,
} from "@/components/ui/sidebar";
import type { Prisma } from "@/generated/prisma/client";
import prisma from "@/lib/prismaClient";
import { countArticlesByFeed } from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";
import Link from "next/link";
import React from "react";

// Only whether an icon exists, not its bytes: the image loads from its route.
const listedFeedInclude = {
  icon: { select: { feedId: true } },
} satisfies Prisma.FeedInclude;

type ListedFeed = Prisma.FeedGetPayload<{
  include: typeof listedFeedInclude;
}>;

const FeedNavigation = async () => {
  const userId = await getUserId();

  // Each badge counts the articles the feed's page lists by default.
  const inboxCounts = await countArticlesByFeed(userId, "inbox");

  const uncategorizedFeeds = await prisma.feed.findMany({
    orderBy: { title: "asc" },
    where: { userId, feedCategoryId: null },
    include: listedFeedInclude,
  });

  const categories = await prisma.feedCategory.findMany({
    where: { userId },
    include: {
      feeds: {
        orderBy: { title: "asc" },
        include: listedFeedInclude,
      },
    },
  });

  const menuItems = (feeds: ListedFeed[]) =>
    feeds.map((feed) => {
      const inboxCount = inboxCounts.get(feed.id) ?? 0;
      return (
        <SidebarMenuItem key={feed.id}>
          <AppSidebarMenuButton href={`/feed/${feed.id}`}>
            <FeedIcon
              feedId={feed.id}
              iconCheckedAt={feed.iconCheckedAt}
              hasIcon={feed.icon !== null}
              paused={!feed.autoRefresh}
            />
            <span
              className={`grow truncate ${feed.autoRefresh ? "" : "text-muted-foreground"}`}
            >
              {feed.title}
              {!feed.autoRefresh && <span className="sr-only"> (paused)</span>}
            </span>
            {inboxCount > 0 && <Badge variant="secondary">{inboxCount}</Badge>}
          </AppSidebarMenuButton>
        </SidebarMenuItem>
      );
    });

  return (
    <SidebarGroup>
      {uncategorizedFeeds.length > 0 && (
        <>
          <SidebarGroupLabel>Uncategorized</SidebarGroupLabel>
          <SidebarGroupContent>
            {menuItems(uncategorizedFeeds)}
          </SidebarGroupContent>
        </>
      )}

      <SidebarGroupContent>
        {categories.map((category) => (
          <React.Fragment key={category.id}>
            <SidebarGroupLabel
              render={<Link href={`/feed/category/${category.id}`} />}
            >
              {category.name}
            </SidebarGroupLabel>
            {menuItems(category.feeds)}
          </React.Fragment>
        ))}
      </SidebarGroupContent>

      <SidebarSeparator />

      <SidebarGroupContent>
        <AddNavActions />
      </SidebarGroupContent>
    </SidebarGroup>
  );
};

export default FeedNavigation;

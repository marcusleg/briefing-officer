import AppSidebarMenuButton from "@/components/navigation/app-sidebar-menu-button";
import FeedIcon from "@/components/navigation/feed-icon";
import { Badge } from "@/components/ui/badge";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { countArticlesByFeed } from "@/lib/repository/articleRepository";
import {
  type FeedGroup,
  listFeedsByCategory,
} from "@/lib/repository/feedRepository";
import { getUserId } from "@/lib/repository/userRepository";
import Link from "next/link";
import React from "react";

const FeedNavigation = async () => {
  const userId = await getUserId();

  // Each badge counts only unread articles, so it tells the reader what is
  // new; Read Later has its own badge in the main links.
  const unreadCounts = await countArticlesByFeed(userId, "unread");

  const groups = await listFeedsByCategory(userId);
  const uncategorized = groups.find(({ category }) => category === null);

  const menuItems = (feeds: FeedGroup["feeds"]) =>
    feeds.map((feed) => {
      const unreadCount = unreadCounts.get(feed.id) ?? 0;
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
            {unreadCount > 0 && (
              <Badge variant="secondary">{unreadCount}</Badge>
            )}
          </AppSidebarMenuButton>
        </SidebarMenuItem>
      );
    });

  return (
    <SidebarGroup>
      {uncategorized && (
        <>
          <SidebarGroupLabel>Uncategorized</SidebarGroupLabel>
          <SidebarGroupContent>
            {menuItems(uncategorized.feeds)}
          </SidebarGroupContent>
        </>
      )}

      <SidebarGroupContent>
        {groups.map(
          ({ category, feeds }) =>
            category && (
              <React.Fragment key={category.id}>
                <SidebarGroupLabel
                  render={<Link href={`/feed/category/${category.id}`} />}
                >
                  {category.name}
                </SidebarGroupLabel>
                {menuItems(feeds)}
              </React.Fragment>
            ),
        )}
      </SidebarGroupContent>
    </SidebarGroup>
  );
};

export default FeedNavigation;

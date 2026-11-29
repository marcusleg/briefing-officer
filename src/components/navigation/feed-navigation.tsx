import AddNavActions from "@/components/navigation/add-nav-actions";
import AppSidebarMenuButton from "@/components/navigation/app-sidebar-menu-button";
import { Badge } from "@/components/ui/badge";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenuItem,
  SidebarSeparator,
} from "@/components/ui/sidebar";
import type { Feed } from "@/generated/prisma/client";
import prisma from "@/lib/prismaClient";
import { countArticlesByFeed } from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";
import { NewspaperIcon, PauseIcon } from "lucide-react";
import Link from "next/link";
import React from "react";

const FeedNavigation = async () => {
  const userId = await getUserId();

  // Each badge counts the articles the feed's page lists by default.
  const inboxCounts = await countArticlesByFeed(userId, "inbox");

  const uncategorizedFeeds = await prisma.feed.findMany({
    orderBy: { title: "asc" },
    where: { userId, feedCategoryId: null },
  });

  const categories = await prisma.feedCategory.findMany({
    where: { userId },
    include: {
      feeds: {
        orderBy: { title: "asc" },
      },
    },
  });

  const menuItems = (feeds: Feed[]) =>
    feeds.map((feed) => {
      const inboxCount = inboxCounts.get(feed.id) ?? 0;
      return (
        <SidebarMenuItem key={feed.id}>
          <AppSidebarMenuButton href={`/feed/${feed.id}`}>
            {feed.autoRefresh ? <NewspaperIcon /> : <PauseIcon />}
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
            <SidebarGroupLabel asChild>
              <Link href={`/feed/category/${category.id}`}>
                {category.name}
              </Link>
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

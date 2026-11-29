"use server";

import AppSidebarMenuButton from "@/components/navigation/app-sidebar-menu-button";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenuBadge,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import {
  getNumberOfReadLaterArticles,
  getNumberOfUnreadArticles,
} from "@/lib/repository/statsRepository";
import { getUserId } from "@/lib/repository/userRepository";
import {
  ArchiveIcon,
  BookmarkIcon,
  FilterIcon,
  HistoryIcon,
  MessageSquareTextIcon,
  NewspaperIcon,
} from "lucide-react";

const MainNavigation = async () => {
  const userId = await getUserId();
  const numberOfUnreadArticles = await getNumberOfUnreadArticles(userId);
  const numberOfReadLaterArticles = await getNumberOfReadLaterArticles(userId);

  const links = [
    {
      href: "/feed",
      icon: NewspaperIcon,
      label: "All Feeds",
      badge: numberOfUnreadArticles > 0 ? numberOfUnreadArticles : undefined,
    },
    {
      href: "/feed/read-later",
      icon: BookmarkIcon,
      label: "Read Later",
      badge:
        numberOfReadLaterArticles > 0 ? numberOfReadLaterArticles : undefined,
    },
    { href: "/feed/history", icon: HistoryIcon, label: "History" },
    {
      href: "/feed/archived",
      icon: ArchiveIcon,
      label: "Archived Articles",
    },
    // No badge: unlike Read Later this is not a queue to work down, and the
    // count only ever grows.
    { href: "/feed/filtered", icon: FilterIcon, label: "Filtered" },
    { href: "/chat", icon: MessageSquareTextIcon, label: "Chat" },
  ];

  return (
    <SidebarGroup>
      <SidebarGroupContent>
        {links.map((link) => (
          <SidebarMenuItem key={link.href}>
            <AppSidebarMenuButton href={link.href}>
              <link.icon />
              <span>{link.label}</span>
            </AppSidebarMenuButton>
            {link.badge && <SidebarMenuBadge>{link.badge}</SidebarMenuBadge>}
          </SidebarMenuItem>
        ))}
      </SidebarGroupContent>
    </SidebarGroup>
  );
};

export default MainNavigation;

import AppSidebarMenuButton from "@/components/navigation/app-sidebar-menu-button";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenuBadge,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { countArticles } from "@/lib/repository/articleRepository";
import { getNumberOfUnreadArticles } from "@/lib/repository/statsRepository";
import { getUserId } from "@/lib/repository/userRepository";
import {
  BookmarkIcon,
  FilterIcon,
  HistoryIcon,
  ListIcon,
  MessageSquareTextIcon,
  NewspaperIcon,
  StarIcon,
} from "lucide-react";

const MainNavigation = async () => {
  const userId = await getUserId();
  const [numberOfUnreadArticles, numberOfReadLaterArticles] = await Promise.all(
    [getNumberOfUnreadArticles(userId), countArticles(userId, "readLater")],
  );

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
      href: "/feed/starred",
      icon: StarIcon,
      label: "Starred",
    },
    { href: "/feed/filtered", icon: FilterIcon, label: "Filtered" },
    { href: "/chat", icon: MessageSquareTextIcon, label: "Chat" },
    { href: "/feed/manage", icon: ListIcon, label: "Manage Feeds" },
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

import { SidebarTopManageLink } from "@/components/feed-management-prototype/sidebar";
import AppSidebarMenuButton from "@/components/navigation/app-sidebar-menu-button";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenuBadge,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { getNumberOfUnreadArticles } from "@/lib/repository/statsRepository";
import { getUserId } from "@/lib/repository/userRepository";
import {
  BookmarkIcon,
  FilterIcon,
  HistoryIcon,
  MessageSquareTextIcon,
  NewspaperIcon,
  StarIcon,
} from "lucide-react";

const MainNavigation = async () => {
  const userId = await getUserId();
  const numberOfUnreadArticles = await getNumberOfUnreadArticles(userId);

  const links = [
    {
      href: "/feed",
      icon: NewspaperIcon,
      label: "All Feeds",
      badge: numberOfUnreadArticles > 0 ? numberOfUnreadArticles : undefined,
    },
    // No badge: Read Later is a backlog, and only the unread count above tells
    // the reader that something new arrived.
    { href: "/feed/read-later", icon: BookmarkIcon, label: "Read Later" },
    { href: "/feed/history", icon: HistoryIcon, label: "History" },
    {
      href: "/feed/starred",
      icon: StarIcon,
      label: "Starred",
    },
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
        <SidebarTopManageLink />
      </SidebarGroupContent>
    </SidebarGroup>
  );
};

export default MainNavigation;

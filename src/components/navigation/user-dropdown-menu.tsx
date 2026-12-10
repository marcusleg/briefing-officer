"use client";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenuButton } from "@/components/ui/sidebar";
import { authClient } from "@/lib/auth-client";
import {
  ChevronUpIcon,
  LogOutIcon,
  SettingsIcon,
  User2Icon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface UserDropdownMenuProps {
  userName: string;
}

const UserDropdownMenu = ({ userName }: UserDropdownMenuProps) => {
  const router = useRouter();

  const handleSignOut = () => {
    authClient.signOut();
    router.push("/sign-in");
    router.refresh();
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<SidebarMenuButton className="cursor-pointer" />}
      >
        <User2Icon /> {userName}
        <ChevronUpIcon className="ml-auto" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" className="w-(--anchor-width)">
        <DropdownMenuItem
          className="cursor-pointer"
          render={<Link href="/settings" />}
        >
          <SettingsIcon />
          <span>Settings</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={handleSignOut} className="cursor-pointer">
          <LogOutIcon />
          <span>Sign out</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default UserDropdownMenu;

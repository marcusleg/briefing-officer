import UserDropdownMenu from "@/components/navigation/user-dropdown-menu";
import { SidebarMenu, SidebarMenuItem } from "@/components/ui/sidebar";
import { getSession } from "@/lib/repository/userRepository";

const UserNavigation = async () => {
  const session = await getSession();

  if (!session) {
    return null;
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <UserDropdownMenu userName={session.user.name} />
      </SidebarMenuItem>
    </SidebarMenu>
  );
};

export default UserNavigation;

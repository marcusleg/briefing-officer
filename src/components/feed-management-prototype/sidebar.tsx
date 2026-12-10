"use client";

// PROTOTYPE for #949, throwaway. See variant.tsx.

import AddCategoryDialog from "@/components/category/add-category-dialog";
import { useVariant } from "@/components/feed-management-prototype/variant";
import FeedForm from "@/components/feed/feed-form";
import AddNavActions from "@/components/navigation/add-nav-actions";
import AppSidebarMenuButton from "@/components/navigation/app-sidebar-menu-button";
import ImportOpmlDialog from "@/components/navigation/import-opml-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarGroupContent,
  SidebarMenuItem,
  SidebarSeparator,
} from "@/components/ui/sidebar";
import {
  DownloadIcon,
  FolderPlusIcon,
  ListIcon,
  PlusIcon,
  UploadIcon,
} from "lucide-react";
import { useState } from "react";

/** A menu to add feeds and categories and to import and export OPML. */
export const AddMenu = ({ trigger }: { trigger: React.ReactElement }) => {
  const [open, setOpen] = useState<"feed" | "category" | "import" | null>(null);
  const close = () => setOpen(null);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={trigger} />
        <DropdownMenuContent align="end" className="min-w-44">
          <DropdownMenuItem onClick={() => setOpen("feed")}>
            <PlusIcon />
            Add Feed
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setOpen("category")}>
            <FolderPlusIcon />
            Add Category
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setOpen("import")}>
            <UploadIcon />
            Import OPML
          </DropdownMenuItem>
          <DropdownMenuItem
            render={<a href="/api/opml" download="briefing-officer.opml" />}
          >
            <DownloadIcon />
            Export OPML
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={open === "feed"} onOpenChange={close}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add A New Feed</DialogTitle>
            <DialogDescription>
              Enter a URL of an RSS or Atom feed.
            </DialogDescription>
          </DialogHeader>
          <FeedForm onSubmitComplete={close} />
        </DialogContent>
      </Dialog>
      <AddCategoryDialog open={open === "category"} setIsDialogOpen={close} />
      <ImportOpmlDialog open={open === "import"} onOpenChange={close} />
    </>
  );
};

/** Above the feed list. */
export const SidebarFeedsHeader = () =>
  useVariant() === "tabs" && (
    <div className="flex items-center justify-between pl-2">
      <span className="text-sm font-semibold">Feeds</span>
      <AddMenu
        trigger={
          <Button aria-label="Add or import feeds" size="icon" variant="ghost">
            <PlusIcon />
          </Button>
        }
      />
    </div>
  );

const ManageFeedsLink = () => (
  <SidebarMenuItem>
    <AppSidebarMenuButton href="/feed/manage-prototype">
      <ListIcon />
      <span>Manage Feeds</span>
    </AppSidebarMenuButton>
  </SidebarMenuItem>
);

/** The last of the main links, right above the feed list. */
export const SidebarTopManageLink = () =>
  useVariant() === "manage-icons-top" && <ManageFeedsLink />;

/** Below the feed list. */
export const SidebarFeedActions = () => {
  const variant = useVariant();

  if (variant === "tabs" || variant === "manage-icons-top") {
    return null;
  }

  return (
    <>
      <SidebarSeparator />
      <SidebarGroupContent>
        {variant.startsWith("manage") ? <ManageFeedsLink /> : <AddNavActions />}
      </SidebarGroupContent>
    </>
  );
};

"use client";

import ImportOpmlDialog from "@/app/feed/manage/import-opml-dialog";
import AddCategoryFormDialogTrigger from "@/components/category/add-category-form-dialog-trigger";
import AddFeedFormDialogTrigger from "@/components/feed/add-feed-form-dialog-trigger";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  DownloadIcon,
  EllipsisIcon,
  FolderPlusIcon,
  PlusIcon,
  UploadIcon,
} from "lucide-react";
import { useState } from "react";

const ManageFeedsActions = () => {
  const [importOpen, setImportOpen] = useState(false);

  return (
    <div className="flex items-center gap-2">
      <AddFeedFormDialogTrigger>
        <Button className="cursor-pointer">
          <PlusIcon />
          Add Feed
        </Button>
      </AddFeedFormDialogTrigger>

      <AddCategoryFormDialogTrigger>
        <Button className="cursor-pointer" variant="outline">
          <FolderPlusIcon />
          Add Category
        </Button>
      </AddCategoryFormDialogTrigger>

      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              aria-label="Import or export feeds"
              className="cursor-pointer"
              size="icon"
              variant="outline"
            />
          }
        >
          <EllipsisIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          <DropdownMenuItem
            className="cursor-pointer"
            onClick={() => setImportOpen(true)}
          >
            <UploadIcon />
            Import OPML
          </DropdownMenuItem>
          {/* A plain link: the route handler sets Content-Disposition, so the
              browser downloads rather than navigates. */}
          <DropdownMenuItem
            className="cursor-pointer"
            render={<a href="/api/opml" download="briefing-officer.opml" />}
          >
            <DownloadIcon />
            Export OPML
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <ImportOpmlDialog open={importOpen} onOpenChange={setImportOpen} />
    </div>
  );
};

export default ManageFeedsActions;

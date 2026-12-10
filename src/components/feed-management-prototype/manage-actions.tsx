"use client";

// PROTOTYPE for #949, throwaway. See variant.tsx.

import AddCategoryFormDialogTrigger from "@/components/category/add-category-form-dialog-trigger";
import AddFeedFormDialogTrigger from "@/components/navigation/add-feed-form-dialog-trigger";
import ImportOpmlDialog from "@/components/navigation/import-opml-dialog";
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

const ManageActions = () => {
  const [importing, setImporting] = useState(false);

  return (
    <div className="flex items-center gap-2">
      <AddFeedFormDialogTrigger>
        <Button>
          <PlusIcon />
          Add Feed
        </Button>
      </AddFeedFormDialogTrigger>
      <AddCategoryFormDialogTrigger>
        <Button variant="outline">
          <FolderPlusIcon />
          Add Category
        </Button>
      </AddCategoryFormDialogTrigger>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              aria-label="Import or export"
              size="icon"
              variant="outline"
            />
          }
        >
          <EllipsisIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          <DropdownMenuItem onClick={() => setImporting(true)}>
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
      <ImportOpmlDialog open={importing} onOpenChange={setImporting} />
    </div>
  );
};

export default ManageActions;

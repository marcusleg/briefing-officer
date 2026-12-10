"use client";

import DeleteFeedDialog from "@/app/feed/manage/delete-feed-dialog";
import { Button } from "@/components/ui/button";
import { Feed } from "@/generated/prisma/client";
import { TrashIcon } from "lucide-react";
import { useState } from "react";

interface DeleteFeedButtonProps {
  feed: Feed;
}

const DeleteFeedButton = ({ feed }: DeleteFeedButtonProps) => {
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  return (
    <>
      <Button
        aria-label={`Delete feed ${feed.title}`}
        className="cursor-pointer"
        onClick={() => setIsDialogOpen(true)}
        size="icon"
        variant="ghost"
      >
        <TrashIcon />
      </Button>

      <DeleteFeedDialog
        feed={feed}
        open={isDialogOpen}
        setIsDialogOpen={setIsDialogOpen}
      />
    </>
  );
};

export default DeleteFeedButton;

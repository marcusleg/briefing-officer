"use client";

import EditFeedDialog from "@/app/feed/manage/edit-feed-dialog";
import { Button } from "@/components/ui/button";
import { Feed } from "@/generated/prisma/client";
import { PencilIcon } from "lucide-react";
import { useState } from "react";

interface EditFeedButtonProps {
  feed: Feed;
}

const EditFeedButton = ({ feed }: EditFeedButtonProps) => {
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  return (
    <>
      <Button
        aria-label={`Edit feed ${feed.title}`}
        className="cursor-pointer"
        onClick={() => setIsDialogOpen(true)}
        size="icon"
        variant="ghost"
      >
        <PencilIcon />
      </Button>

      <EditFeedDialog
        feed={feed}
        open={isDialogOpen}
        setIsDialogOpen={setIsDialogOpen}
      />
    </>
  );
};

export default EditFeedButton;

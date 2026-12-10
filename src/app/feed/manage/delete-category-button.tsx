"use client";

import DeleteCategoryDialog from "@/app/feed/manage/delete-category-dialog";
import { Button } from "@/components/ui/button";
import { FeedCategory } from "@/generated/prisma/client";
import { TrashIcon } from "lucide-react";
import { useState } from "react";

interface DeleteCategoryButtonProps {
  category: FeedCategory;
}

const DeleteCategoryButton = ({ category }: DeleteCategoryButtonProps) => {
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  return (
    <>
      <Button
        aria-label={`Delete category ${category.name}`}
        className="cursor-pointer"
        onClick={() => setIsDialogOpen(true)}
        size="icon"
        variant="ghost"
      >
        <TrashIcon />
      </Button>

      <DeleteCategoryDialog
        category={category}
        open={isDialogOpen}
        setIsDialogOpen={setIsDialogOpen}
      />
    </>
  );
};

export default DeleteCategoryButton;

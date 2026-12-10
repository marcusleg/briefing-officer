"use client";

import EditCategoryDialog from "@/app/feed/manage/edit-category-dialog";
import { Button } from "@/components/ui/button";
import { FeedCategory } from "@/generated/prisma/client";
import { PencilIcon } from "lucide-react";
import { useState } from "react";

interface EditCategoryButtonProps {
  category: FeedCategory;
}

const EditCategoryButton = ({ category }: EditCategoryButtonProps) => {
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  return (
    <>
      <Button
        aria-label={`Edit category ${category.name}`}
        className="cursor-pointer"
        onClick={() => setIsDialogOpen(true)}
        size="icon"
        variant="ghost"
      >
        <PencilIcon />
      </Button>

      <EditCategoryDialog
        category={category}
        open={isDialogOpen}
        setIsDialogOpen={setIsDialogOpen}
      />
    </>
  );
};

export default EditCategoryButton;

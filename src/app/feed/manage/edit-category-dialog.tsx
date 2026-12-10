"use client";

import CategoryForm from "@/components/category/category-form";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FeedCategory } from "@/generated/prisma/client";

interface EditCategoryDialogProps {
  category: FeedCategory;
  open: boolean;
  setIsDialogOpen: (open: boolean) => void;
}

const EditCategoryDialog = ({
  category,
  open,
  setIsDialogOpen,
}: EditCategoryDialogProps) => {
  return (
    <Dialog open={open} onOpenChange={setIsDialogOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit category</DialogTitle>
        </DialogHeader>

        <CategoryForm
          editCategory={category}
          onSubmitComplete={() => setIsDialogOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
};

export default EditCategoryDialog;

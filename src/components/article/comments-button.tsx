"use client";

import { buttonVariants } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Article } from "@/generated/prisma/client";
import { cn } from "@/lib/utils";
import { MessageSquare } from "lucide-react";
import Link from "next/link";

interface CommentsButtonProps {
  article: Pick<Article, "commentsLink">;
  variant?: "secondary" | "ghost";
}

const CommentsButton = ({
  article,
  variant = "secondary",
}: CommentsButtonProps) => {
  if (!article.commentsLink) return null;

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger
          render={
            <Link
              href={article.commentsLink}
              target="_blank"
              referrerPolicy="no-referrer"
              className={cn(
                buttonVariants({ variant, size: "icon" }),
                "cursor-pointer",
              )}
            />
          }
        >
          <MessageSquare className="size-4" />
        </TooltipTrigger>
        <TooltipContent>Comments</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

export default CommentsButton;

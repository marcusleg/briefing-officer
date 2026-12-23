"use client";

import { dismissArticlesOlderThanXDays } from "@/app/feed/article-actions";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ArticleScope } from "@/lib/repository/articleRepository";
import { articleCount } from "@/lib/utils";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

interface DismissOlderButtonProps {
  disabled?: boolean;
  scope: ArticleScope;
}

const DismissOlderButton = ({ disabled, scope }: DismissOlderButtonProps) => {
  const [isOpen, setIsOpen] = useState(false);

  const handleClick = async (days: number) => {
    try {
      const count = await dismissArticlesOlderThanXDays(scope, days);

      toast.message(`${articleCount(count)} dismissed.`);
    } catch (error) {
      toast.error("An error occurred dismissing articles.");
    }
  };

  return (
    <DropdownMenu onOpenChange={setIsOpen} open={isOpen}>
      <DropdownMenuTrigger
        disabled={disabled}
        render={
          <Button
            className="cursor-pointer"
            disabled={disabled}
            variant="outline"
          />
        }
      >
        <CheckIcon />
        Dismiss
        {isOpen ? (
          <ChevronDownIcon className="rotate-180 transition-transform" />
        ) : (
          <ChevronDownIcon className="transition-transform" />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem onClick={() => handleClick(0)}>
          All articles
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => handleClick(1)}>
          Older than one day
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => handleClick(2)}>
          Older than two days
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => handleClick(3)}>
          Older than three days
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => handleClick(7)}>
          Older than one week
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => handleClick(14)}>
          Older than two weeks
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default DismissOlderButton;

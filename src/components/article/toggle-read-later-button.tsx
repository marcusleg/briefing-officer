import {
  markArticleAsReadLater,
  markArticleAsUnread,
  undoArticleStatusChange,
} from "@/app/feed/article-actions";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { CardArticle } from "@/lib/repository/articleRepository";
import { BookmarkIcon } from "lucide-react";
import { toast } from "sonner";

/** Saves the article for later and offers an Undo, as the button and "l" do. */
export const saveForLater = async (article: CardArticle) => {
  const previous = await markArticleAsReadLater(article.id);

  toast("Article Added To Read Later", {
    description: <span className="italic">{article.title}</span>,
    action: {
      label: "Undo",
      onClick: () => undoArticleStatusChange(article.id, previous),
    },
  });
};

const ToggleReadLaterButton = ({
  article,
  variant = "secondary",
}: {
  article: CardArticle;
  variant?: "secondary" | "ghost";
}) => {
  const isReadLater = article.status === "READ_LATER";

  const handleRemoveFromReadLaterClick = async () => {
    const previous = await markArticleAsUnread(article.id);

    toast("Article Removed From Read Later", {
      description: <span className="italic">{article.title}</span>,
      action: {
        label: "Undo",
        onClick: () => undoArticleStatusChange(article.id, previous),
      },
    });
  };

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant={variant}
              size="icon"
              onClick={
                isReadLater
                  ? handleRemoveFromReadLaterClick
                  : () => saveForLater(article)
              }
              className="cursor-pointer"
              aria-label={isReadLater ? "Remove from Read Later" : "Read Later"}
            />
          }
        >
          <BookmarkIcon
            className={`size-4 ${isReadLater ? "fill-current" : "fill-transparent"}`}
          />
        </TooltipTrigger>
        <TooltipContent>
          {isReadLater ? "Remove from Read Later" : "Read Later"}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

export default ToggleReadLaterButton;

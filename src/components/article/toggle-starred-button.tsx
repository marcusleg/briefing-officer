import { starArticle, unstarArticle } from "@/app/feed/article-actions";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { CardArticle } from "@/lib/repository/articleRepository";
import { StarIcon } from "lucide-react";
import { toast } from "sonner";

const ToggleStarredButton = ({
  article,
  variant = "secondary",
}: {
  article: CardArticle;
  variant?: "secondary" | "ghost";
}) => {
  const handleStarClick = async () => {
    await starArticle(article.id);

    toast("Article Starred", {
      description: <span className="italic">{article.title}</span>,
      action: {
        label: "Undo",
        onClick: async () => await unstarArticle(article.id),
      },
    });
  };

  const handleUnstarClick = async () => {
    await unstarArticle(article.id);

    toast("Article Unstarred", {
      description: <span className="italic">{article.title}</span>,
      action: {
        label: "Undo",
        onClick: async () => await starArticle(article.id),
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
              onClick={article.starred ? handleUnstarClick : handleStarClick}
              className="cursor-pointer"
            />
          }
        >
          <StarIcon
            className={`size-4 ${article.starred ? "fill-current" : "fill-transparent"}`}
          />
        </TooltipTrigger>
        <TooltipContent>{article.starred ? "Unstar" : "Star"}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

export default ToggleStarredButton;

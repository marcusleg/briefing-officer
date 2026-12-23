import { triage, triageActionFor } from "@/components/article/triage";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { CardArticle } from "@/lib/repository/articleRepository";
import { BookmarkIcon } from "lucide-react";

const LABELS = {
  saveForLater: "Read Later",
  removeFromReadLater: "Remove from Read Later",
} as const;

const ToggleReadLaterButton = ({
  article,
  variant = "secondary",
}: {
  article: CardArticle;
  variant?: "secondary" | "ghost";
}) => {
  const action = triageActionFor(article, "toggleReadLater");

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant={variant}
              size="icon"
              onClick={() => triage(article, "toggleReadLater")}
              className="cursor-pointer"
              aria-label={LABELS[action]}
            />
          }
        >
          <BookmarkIcon
            className={`size-4 ${action === "removeFromReadLater" ? "fill-current" : "fill-transparent"}`}
          />
        </TooltipTrigger>
        <TooltipContent>{LABELS[action]}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

export default ToggleReadLaterButton;

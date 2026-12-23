import { triage, triageActionFor } from "@/components/article/triage";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { CardArticle } from "@/lib/repository/articleRepository";
import { StarIcon } from "lucide-react";

const LABELS = { star: "Star", unstar: "Unstar" } as const;

const ToggleStarredButton = ({
  article,
  variant = "secondary",
}: {
  article: CardArticle;
  variant?: "secondary" | "ghost";
}) => {
  const action = triageActionFor(article, "toggleStar");

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant={variant}
              size="icon"
              onClick={() => triage(article, "toggleStar")}
              className="cursor-pointer"
              aria-label={LABELS[action]}
            />
          }
        >
          <StarIcon
            className={`size-4 ${action === "unstar" ? "fill-current" : "fill-transparent"}`}
          />
        </TooltipTrigger>
        <TooltipContent>{LABELS[action]}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

export default ToggleStarredButton;

import { buttonVariants } from "@/components/ui/button";
import type { CardArticle } from "@/lib/repository/articleRepository";
import { cn } from "@/lib/utils";
import { Sparkles } from "lucide-react";
import Link from "next/link";

interface TextSummaryButtonProps {
  article: CardArticle;
  className?: string;
}

const TextSummaryButton = ({ article, className }: TextSummaryButtonProps) => {
  return (
    <Link
      href={`/feed/${article.feed.id}/article/${article.id}/text-summary`}
      className={cn(
        buttonVariants({ variant: "secondary" }),
        className ?? "justify-start text-sm",
      )}
      aria-label="Text summary"
    >
      <Sparkles className="mr-1 size-4" />
      Summarize
    </Link>
  );
};

export default TextSummaryButton;

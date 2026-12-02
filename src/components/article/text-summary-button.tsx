import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Sparkles } from "lucide-react";
import Link from "next/link";

interface TextSummaryButtonProps {
  feedId: number;
  articleId: number;
  className?: string;
}

const TextSummaryButton = ({
  feedId,
  articleId,
  className,
}: TextSummaryButtonProps) => {
  return (
    <Link
      href={`/feed/${feedId}/article/${articleId}/text-summary`}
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

"use client";

import CommentsButton from "@/components/article/comments-button";
import DismissButton from "@/components/article/dismiss-button";
import NotInterestedButton from "@/components/article/not-interested-button";
import TextSummaryButton from "@/components/article/text-summary-button";
import ToggleReadLaterButton from "@/components/article/toggle-read-later-button";
import ToggleStarredButton from "@/components/article/toggle-starred-button";
import VisitButton from "@/components/article/visit-button";
import type { CardArticle } from "@/lib/repository/articleRepository";
import { cn } from "@/lib/utils";
import { ClockIcon } from "lucide-react";

interface ArticleCardActionsProps {
  article: CardArticle;
  /** The page rendering this row, so it can suppress its own entry. */
  currentPage?: "text-summary";
  onAfterDismiss?: () => void;
}

const ReadingTimeLabel = ({ readingTime }: { readingTime: string }) => (
  <span className="text-muted-foreground flex items-center gap-1 text-xs">
    <ClockIcon className="size-3" />
    {readingTime}
  </span>
);

const IconActions = ({
  article,
  variant,
}: {
  article: CardArticle;
  variant?: "ghost";
}) => (
  <>
    <ToggleReadLaterButton article={article} variant={variant} />
    <ToggleStarredButton article={article} variant={variant} />
    {article.status !== "FILTERED" && (
      <NotInterestedButton article={article} variant={variant} />
    )}
    <CommentsButton article={article} variant={variant} />
  </>
);

const LabelledActions = ({
  article,
  className,
  currentPage,
  onAfterDismiss,
}: {
  article: CardArticle;
  className: string;
  currentPage?: ArticleCardActionsProps["currentPage"];
  onAfterDismiss?: () => void;
}) => (
  <>
    <DismissButton
      article={article}
      className={className}
      onAfterDismiss={onAfterDismiss}
    />
    {currentPage !== "text-summary" && (
      <TextSummaryButton article={article} className={className} />
    )}
    <VisitButton article={article} className={className} />
  </>
);

/**
 * Below 390 px the three labeled buttons of an article card don't fit their row
 * with icons, so they drop the icons and tighten their padding. `has-[>svg]`
 * matches the hidden icon too, so it needs its own padding override. The text
 * summary page has only two buttons, which fit with their icons.
 */
const COMPACT_LABELED_ACTIONS =
  "max-[390px]:has-[>svg]:px-2 max-[390px]:[&_svg]:hidden";

const ArticleCardActions = (props: ArticleCardActionsProps) => {
  const { readingTime } = props.article;

  return (
    <>
      {/* Mobile: row 1 — reading time left, icon buttons right */}
      <div className="flex w-full items-center gap-2 md:hidden">
        {readingTime && <ReadingTimeLabel readingTime={readingTime} />}
        <div className="grow" />
        <IconActions article={props.article} variant="ghost" />
      </div>

      {/* Mobile: row 2 — full-width labeled buttons */}
      <div className="flex w-full gap-2 md:hidden">
        <LabelledActions
          article={props.article}
          className={cn(
            "flex-1 cursor-pointer justify-center text-sm",
            props.currentPage !== "text-summary" && COMPACT_LABELED_ACTIONS,
          )}
          currentPage={props.currentPage}
          onAfterDismiss={props.onAfterDismiss}
        />
      </div>

      {/* Desktop: single row */}
      <div className="hidden md:flex md:w-full md:items-center md:gap-2">
        {readingTime && <ReadingTimeLabel readingTime={readingTime} />}
        <div className="grow" />
        <IconActions article={props.article} />
        <LabelledActions
          article={props.article}
          className="cursor-pointer justify-start text-sm"
          currentPage={props.currentPage}
          onAfterDismiss={props.onAfterDismiss}
        />
      </div>
    </>
  );
};

export default ArticleCardActions;

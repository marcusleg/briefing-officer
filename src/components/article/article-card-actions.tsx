"use client";

import CommentsButton from "@/components/article/comments-button";
import DismissButton from "@/components/article/dismiss-button";
import NotInterestedButton from "@/components/article/not-interested-button";
import TextSummaryButton from "@/components/article/text-summary-button";
import ToggleArchivedButton from "@/components/article/toggle-archived-button";
import ToggleReadLaterButton from "@/components/article/toggle-read-later-button";
import VisitButton from "@/components/article/visit-button";
import type { ArticleStatus, Prisma } from "@/generated/prisma/client";
import { ClockIcon } from "lucide-react";
import readingTime from "reading-time";

type Article = Prisma.ArticleGetPayload<{
  include: { feed: true; scrape: true };
}>;

type ReadingTime = ReturnType<typeof readingTime>;

interface ArticleCardActionsProps {
  article: Article;
  /** The page rendering this row, so it can suppress its own entry. */
  currentPage?: "text-summary";
  onAfterDismiss?: () => void;
  onAfterReadLater?: () => void;
  onAfterNotInterested?: (previousStatus: ArticleStatus) => void;
}

const ReadingTimeLabel = ({ readingTime }: { readingTime: ReadingTime }) => (
  <span className="text-muted-foreground flex items-center gap-1 text-xs">
    <ClockIcon className="size-3" />
    {readingTime.text}
  </span>
);

const IconActions = ({
  article,
  variant,
  onAfterReadLater,
  onAfterNotInterested,
}: {
  article: Article;
  variant?: "ghost";
  onAfterReadLater?: () => void;
  onAfterNotInterested?: (previousStatus: ArticleStatus) => void;
}) => (
  <>
    <ToggleReadLaterButton
      article={article}
      variant={variant}
      onAfterReadLater={onAfterReadLater}
    />
    <ToggleArchivedButton article={article} variant={variant} />
    {article.status !== "FILTERED" && (
      <NotInterestedButton
        article={article}
        variant={variant}
        onAfterNotInterested={onAfterNotInterested}
      />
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
  article: Article;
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
      <TextSummaryButton
        feedId={article.feedId}
        articleId={article.id}
        className={className}
      />
    )}
    <VisitButton article={article} className={className} />
  </>
);

const ArticleCardActions = (props: ArticleCardActionsProps) => {
  const articleReadingTime = props.article.scrape
    ? readingTime(props.article.scrape.textContent)
    : undefined;

  return (
    <>
      {/* Mobile: row 1 — reading time left, icon buttons right */}
      <div className="flex w-full items-center gap-2 md:hidden">
        {articleReadingTime && (
          <ReadingTimeLabel readingTime={articleReadingTime} />
        )}
        <div className="grow" />
        <IconActions
          article={props.article}
          variant="ghost"
          onAfterReadLater={props.onAfterReadLater}
          onAfterNotInterested={props.onAfterNotInterested}
        />
      </div>

      {/* Mobile: row 2 — full-width labeled buttons */}
      <div className="flex w-full gap-2 md:hidden">
        <LabelledActions
          article={props.article}
          className="flex-1 cursor-pointer justify-center text-sm"
          currentPage={props.currentPage}
          onAfterDismiss={props.onAfterDismiss}
        />
      </div>

      {/* Desktop: single row */}
      <div className="hidden md:flex md:w-full md:items-center md:gap-2">
        {articleReadingTime && (
          <ReadingTimeLabel readingTime={articleReadingTime} />
        )}
        <div className="grow" />
        <IconActions
          article={props.article}
          onAfterReadLater={props.onAfterReadLater}
          onAfterNotInterested={props.onAfterNotInterested}
        />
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

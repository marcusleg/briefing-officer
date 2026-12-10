import IntlRelativeTime from "@/components/intl-relative-time";

interface FeedTitleProps {
  title: string;
  /** Omit for a heading that does not show a count. */
  articleCount?: number;
  lastUpdated?: Date;
}

const FeedTitle = ({ title, articleCount, lastUpdated }: FeedTitleProps) => {
  const hasCount = articleCount !== undefined;

  return (
    <div>
      <h2 className="text-3xl font-bold tracking-tight wrap-anywhere">
        {title}
      </h2>
      {(hasCount || lastUpdated) && (
        <div className="text-muted-foreground mt-2 flex items-center gap-2 text-sm">
          {hasCount && <span>{articleCount} articles</span>}
          {lastUpdated && (
            <>
              {hasCount && <span>•</span>}
              <span>
                Last updated <IntlRelativeTime date={lastUpdated} />
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default FeedTitle;

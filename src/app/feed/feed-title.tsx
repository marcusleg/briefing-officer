import IntlRelativeTime from "@/components/intl-relative-time";
import { articleCount } from "@/lib/utils";

interface FeedTitleProps {
  title: string;
  /** Omit for a heading that does not show a count. */
  count?: number;
  lastUpdated?: Date;
}

const FeedTitle = ({ title, count, lastUpdated }: FeedTitleProps) => {
  const hasCount = count !== undefined;

  return (
    <div>
      <h2 className="text-3xl font-bold tracking-tight wrap-anywhere">
        {title}
      </h2>
      {(hasCount || lastUpdated) && (
        <div className="text-muted-foreground mt-2 flex items-center gap-2 text-sm">
          {hasCount && <span>{articleCount(count)}</span>}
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

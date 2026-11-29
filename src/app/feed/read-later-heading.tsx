import FeedTitle from "@/app/feed/feed-title";
import type { ListedArticle } from "@/lib/repository/articleRepository";

interface ReadLaterHeadingProps {
  /** An inbox list; the heading counts its Read Later articles. */
  articles: ListedArticle[];
}

/** Separates an inbox list's Read Later articles from its unread ones. */
const ReadLaterHeading = ({ articles }: ReadLaterHeadingProps) => (
  <div className="mt-6">
    <FeedTitle
      title="Read Later"
      articleCount={
        articles.filter((article) => article.status === "READ_LATER").length
      }
    />
  </div>
);

export default ReadLaterHeading;

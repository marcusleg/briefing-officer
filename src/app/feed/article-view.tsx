import { feedViewLabel } from "@/app/feed/[feedId]/feed-views";
import EmptyArticleView, {
  type ListedView,
} from "@/app/feed/empty-article-view";
import FeedTitle from "@/app/feed/feed-title";
import SectionHeading from "@/app/feed/section-heading";
import ArticleList from "@/components/article/article-list";
import ArticlePager from "@/components/article/article-pager";
import {
  listArticles,
  searchArticles,
  type ArticlePage,
  type ArticleScope,
  type PageRequest,
} from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";

/**
 * Which of the reader's articles to show: one of their article views, or the
 * results of a search.
 *
 * `scope` narrows a view to one of the reader's own feeds or categories;
 * without it, the view holds the articles of all their feeds. Only a feed has
 * a view of all its articles. `page` is the page request as it appears in the
 * page's URL; the inbox and Read Later are listed in full whatever it says.
 */
type ArticleViewProps =
  | { view: "inbox"; scope?: ArticleScope; page?: PageRequest }
  | {
      view: "readLater" | "history" | "filtered";
      scope?: { feedId: number };
      page?: PageRequest;
    }
  | { view: "all"; scope: { feedId: number }; page?: PageRequest }
  | { view: "starred"; scope?: undefined; page?: PageRequest }
  | { view: "search"; query: string; scope?: undefined; page?: undefined };

/** The page titles of the views that head their own page. */
const pageTitles: Record<Exclude<ListedView, "inbox" | "all">, string> = {
  readLater: "Read Later",
  starred: "Starred",
  history: "History",
  filtered: "Filtered",
  search: "Search Results",
};

/**
 * The list part of a page that lists articles: the signed-in reader's articles
 * in a view, under headings that count them, with the pager of a paged view,
 * or the view's empty state. The page around it keeps its breadcrumb and
 * heading buttons.
 *
 * A view of all feeds other than the inbox is headed by the page's title. The
 * inbox and a view narrowed to a feed or category get section headings
 * instead, below the title and buttons of the page around them.
 *
 * The inbox is one list under two headings, Unread and Read Later, so "n" and
 * "p" move across both. With nothing unread, the empty state takes the place
 * of the unread articles and whatever is saved for later still follows it.
 *
 * Showing another view, scope, page or search starts a new list, with all its
 * articles on screen. Rendered again with the same ones, it is the same list,
 * which holds articles that arrive behind "Show N new articles".
 */
const ArticleView = async (props: ArticleViewProps) => {
  const { view, scope, page = {} } = props;
  const query = props.view === "search" ? props.query : undefined;
  const { articles, total, older, newer } = await listFor(props);

  /** How many articles follow the inbox's Read Later heading. */
  const readLaterCount =
    view === "inbox"
      ? articles.filter((article) => article.status === "READ_LATER").length
      : 0;
  /** How many articles the first heading counts, across all pages. */
  const count = total - readLaterCount;
  const nothingUnderFirstHeading = articles.length === readLaterCount;

  return (
    <div className="flex flex-col gap-4">
      {view === "inbox" || scope ? (
        <SectionHeading
          title={view === "inbox" ? "Unread" : feedViewLabel(view)}
          count={count > 0 ? count : undefined}
        />
      ) : (
        <FeedTitle title={pageTitles[view]} count={count} />
      )}

      {nothingUnderFirstHeading && (
        <EmptyArticleView
          view={view}
          feedId={scope && "feedId" in scope ? scope.feedId : undefined}
          readLaterCount={readLaterCount}
        />
      )}

      {articles.length > 0 && (
        <ArticleList
          key={JSON.stringify([view, scope, page.older, page.newer, query])}
          articles={articles}
          readLaterHeading={
            view === "inbox" && (
              <div className="mt-6">
                <SectionHeading title="Read Later" count={readLaterCount} />
              </div>
            )
          }
        />
      )}

      <ArticlePager older={older} newer={newer} />
    </div>
  );
};

const listFor = async (props: ArticleViewProps): Promise<ArticlePage> => {
  const userId = await getUserId();
  if (props.view === "search") {
    const articles = await searchArticles(userId, props.query);
    return { articles, total: articles.length };
  }
  return listArticles(userId, props.view, props);
};

export default ArticleView;

import NoUnreadFeedArticles from "@/app/feed/[feedId]/no-unread-articles";
import NoUnreadArticles from "@/app/feed/no-unread-articles";
import SectionHeading from "@/app/feed/section-heading";
import ArticleList from "@/components/article/article-list";
import prisma from "@/lib/prismaClient";
import {
  listArticles,
  type ArticleScope,
  type PageRequest,
} from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";

interface ArticleViewProps {
  /** Which of the reader's article views to show. */
  view: "inbox";
  /**
   * One of the reader's own feeds or categories to narrow the view to.
   * Without it, the view holds the articles of all their feeds.
   */
  scope?: ArticleScope;
  /**
   * The page request as it appears in the page's URL. The inbox is listed in
   * full whatever it says.
   */
  page?: PageRequest;
}

/**
 * The list part of a page that lists articles: the signed-in reader's articles
 * in a view, under headings that count them, or the view's empty state. The
 * page around it keeps its title, breadcrumb and heading buttons.
 *
 * The inbox is one list under two headings, Unread and Read Later, so "n" and
 * "p" move across both. With nothing unread, the empty state takes the place
 * of the unread articles and whatever is saved for later still follows it.
 *
 * Showing another view, scope or page starts a new list, with all its
 * articles on screen. Rendered again with the same three, it is the same list,
 * which holds articles that arrive behind "Show N new articles".
 */
const ArticleView = async ({ view, scope, page = {} }: ArticleViewProps) => {
  const userId = await getUserId();

  const { articles } = await listArticles(userId, view, { scope, page });
  const unreadCount = articles.filter(
    (article) => article.status === "UNREAD",
  ).length;
  const readLaterCount = articles.length - unreadCount;

  return (
    <div className="flex flex-col gap-4">
      <SectionHeading
        title="Unread"
        count={unreadCount > 0 ? unreadCount : undefined}
      />

      {unreadCount === 0 &&
        (scope && "feedId" in scope ? (
          <NoUnreadFeedArticles
            feed={await prisma.feed.findUniqueOrThrow({
              where: { id: scope.feedId, userId },
            })}
          />
        ) : (
          <NoUnreadArticles readLaterCount={readLaterCount} />
        ))}

      {articles.length > 0 && (
        <ArticleList
          key={JSON.stringify([view, scope, page.older, page.newer])}
          articles={articles}
          readLaterHeading={
            <div className="mt-6">
              <SectionHeading title="Read Later" count={readLaterCount} />
            </div>
          }
        />
      )}
    </div>
  );
};

export default ArticleView;

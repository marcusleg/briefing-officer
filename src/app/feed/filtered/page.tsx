import FeedTitle from "@/app/feed/feed-title";
import NoFilteredArticles from "@/app/feed/filtered/no-filtered-articles";
import ArticleList from "@/components/article/article-list";
import TopNavigation from "@/components/navigation/top-navigation";
import { auth } from "@/lib/auth";
import { listArticles } from "@/lib/repository/articleRepository";
import { headers } from "next/headers";

const FilteredPage = async () => {
  const session = await auth.api.getSession({ headers: await headers() });

  if (!session) {
    return null;
  }

  const articles = await listArticles(session.user.id, "filtered");

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation
        segments={[{ name: "Feeds", href: "/feed" }]}
        page="Filtered"
      />

      <FeedTitle title="Filtered" articleCount={articles.length} />

      <div className="flex flex-col gap-4">
        {articles.length > 0 ? (
          <ArticleList articles={articles} />
        ) : (
          <NoFilteredArticles />
        )}
      </div>
    </div>
  );
};

export default FilteredPage;

import FeedTitle from "@/app/feed/feed-title";
import NoFilteredArticles from "@/app/feed/filtered/no-filtered-articles";
import ArticleList from "@/components/article/article-list";
import ArticlePager from "@/components/article/article-pager";
import TopNavigation from "@/components/navigation/top-navigation";
import { auth } from "@/lib/auth";
import {
  listArticles,
  type PageRequest,
} from "@/lib/repository/articleRepository";
import { headers } from "next/headers";

interface FilteredPageProps {
  searchParams: Promise<PageRequest>;
}

const FilteredPage = async (props: FilteredPageProps) => {
  const page = await props.searchParams;
  const session = await auth.api.getSession({ headers: await headers() });

  if (!session) {
    return null;
  }

  const { articles, total, older, newer } = await listArticles(
    session.user.id,
    "filtered",
    { page },
  );

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation
        segments={[{ name: "Feeds", href: "/feed" }]}
        page="Filtered"
      />

      <FeedTitle title="Filtered" articleCount={total} />

      <div className="flex flex-col gap-4">
        {articles.length > 0 ? (
          <>
            <ArticleList key={JSON.stringify(page)} articles={articles} />
            <ArticlePager older={older} newer={newer} />
          </>
        ) : (
          <NoFilteredArticles />
        )}
      </div>
    </div>
  );
};

export default FilteredPage;

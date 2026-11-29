import ArticleList from "@/components/article/article-list";
import ArticlePager from "@/components/article/article-pager";
import TopNavigation from "@/components/navigation/top-navigation";
import Typography from "@/components/ui/typography";
import { auth } from "@/lib/auth";
import {
  listArticles,
  type PageRequest,
} from "@/lib/repository/articleRepository";
import { headers } from "next/headers";
import FeedTitle from "../feed-title";

interface ArchivedArticlesPageProps {
  searchParams: Promise<PageRequest>;
}

const ArchivedArticlesPage = async (props: ArchivedArticlesPageProps) => {
  const page = await props.searchParams;
  const session = await auth.api.getSession({ headers: await headers() });

  if (!session) {
    return null;
  }

  const { articles, total, older, newer } = await listArticles(
    session.user.id,
    "archived",
    { page },
  );

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation
        segments={[{ name: "Feeds", href: "/feed" }]}
        page="Archived Articles"
      />

      <FeedTitle title="Archived Articles" articleCount={total} />

      <div className="flex flex-col gap-4">
        {articles.length > 0 ? (
          <>
            <ArticleList key={JSON.stringify(page)} articles={articles} />
            <ArticlePager older={older} newer={newer} />
          </>
        ) : (
          <Typography
            variant="p"
            className="text-muted-foreground my-8 text-center text-lg"
          >
            You haven&apos;t archived any articles yet.
          </Typography>
        )}
      </div>
    </div>
  );
};

export default ArchivedArticlesPage;

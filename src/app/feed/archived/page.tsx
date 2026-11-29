import ArticleList from "@/components/article/article-list";
import TopNavigation from "@/components/navigation/top-navigation";
import Typography from "@/components/ui/typography";
import { auth } from "@/lib/auth";
import { listArticles } from "@/lib/repository/articleRepository";
import { headers } from "next/headers";
import FeedTitle from "../feed-title";

const ArchivedArticlesPage = async () => {
  const session = await auth.api.getSession({ headers: await headers() });

  if (!session) {
    return null;
  }

  const articles = await listArticles(session.user.id, "archived");

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation
        segments={[{ name: "Feeds", href: "/feed" }]}
        page="Archived Articles"
      />

      <FeedTitle title="Archived Articles" articleCount={articles.length} />

      <div className="flex flex-col gap-4">
        {articles.length > 0 ? (
          <ArticleList articles={articles} />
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

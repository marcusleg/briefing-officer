import ArticleList from "@/components/article/article-list";
import TopNavigation from "@/components/navigation/top-navigation";
import { auth } from "@/lib/auth";
import { listArticles } from "@/lib/repository/articleRepository";
import { headers } from "next/headers";
import FeedTitle from "../feed-title";

const HistoryPage = async () => {
  const session = await auth.api.getSession({ headers: await headers() });

  if (!session) {
    return null;
  }

  const articles = await listArticles(session.user.id, "history");

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation
        segments={[{ name: "Feeds", href: "/feed" }]}
        page="History"
      />

      <FeedTitle title="History" articleCount={articles.length} />

      <div className="flex flex-col gap-4">
        <ArticleList articles={articles} />
      </div>
    </div>
  );
};

export default HistoryPage;

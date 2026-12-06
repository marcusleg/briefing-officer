import ArticleList from "@/components/article/article-list";
import ArticlePager from "@/components/article/article-pager";
import TopNavigation from "@/components/navigation/top-navigation";
import {
  listArticles,
  type PageRequest,
} from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";
import FeedTitle from "../feed-title";

interface HistoryPageProps {
  searchParams: Promise<PageRequest>;
}

const HistoryPage = async (props: HistoryPageProps) => {
  const page = await props.searchParams;
  const userId = await getUserId();

  const { articles, total, older, newer } = await listArticles(
    userId,
    "history",
    { page },
  );

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation
        segments={[{ name: "Feeds", href: "/feed" }]}
        page="History"
      />

      <FeedTitle title="History" articleCount={total} />

      <div className="flex flex-col gap-4">
        <ArticleList key={JSON.stringify(page)} articles={articles} />
        <ArticlePager older={older} newer={newer} />
      </div>
    </div>
  );
};

export default HistoryPage;

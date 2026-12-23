import ArticleView from "@/app/feed/article-view";
import TopNavigation from "@/components/navigation/top-navigation";
import type { PageRequest } from "@/lib/repository/articleRepository";

interface HistoryPageProps {
  searchParams: Promise<PageRequest>;
}

const HistoryPage = async ({ searchParams }: HistoryPageProps) => (
  <div className="flex flex-col gap-4">
    <TopNavigation
      segments={[{ name: "Feeds", href: "/feed" }]}
      page="History"
    />

    <ArticleView view="history" page={await searchParams} />
  </div>
);

export default HistoryPage;

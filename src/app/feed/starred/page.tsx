import ArticleView from "@/app/feed/article-view";
import TopNavigation from "@/components/navigation/top-navigation";
import type { PageRequest } from "@/lib/repository/articleRepository";

interface StarredPageProps {
  searchParams: Promise<PageRequest>;
}

const StarredPage = async ({ searchParams }: StarredPageProps) => (
  <div className="flex flex-col gap-4">
    <TopNavigation
      segments={[{ name: "Feeds", href: "/feed" }]}
      page="Starred"
    />

    <ArticleView view="starred" page={await searchParams} />
  </div>
);

export default StarredPage;

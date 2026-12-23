import ArticleView from "@/app/feed/article-view";
import TopNavigation from "@/components/navigation/top-navigation";
import type { PageRequest } from "@/lib/repository/articleRepository";

interface FilteredPageProps {
  searchParams: Promise<PageRequest>;
}

const FilteredPage = async ({ searchParams }: FilteredPageProps) => (
  <div className="flex flex-col gap-4">
    <TopNavigation
      segments={[{ name: "Feeds", href: "/feed" }]}
      page="Filtered"
    />

    <ArticleView view="filtered" page={await searchParams} />
  </div>
);

export default FilteredPage;

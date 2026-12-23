import ArticleView from "@/app/feed/article-view";
import TopNavigation from "@/components/navigation/top-navigation";

interface ArticleSearchResultsPageProps {
  searchParams: Promise<{ q?: string }>;
}

const ArticleSearchResultsPage = async ({
  searchParams,
}: ArticleSearchResultsPageProps) => (
  <div className="flex flex-col gap-4">
    <TopNavigation
      segments={[{ name: "Feeds", href: "/feed" }]}
      page="Search Results"
    />

    <ArticleView view="search" query={(await searchParams).q ?? ""} />
  </div>
);

export default ArticleSearchResultsPage;

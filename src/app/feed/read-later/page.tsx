import ArticleView from "@/app/feed/article-view";
import TopNavigation from "@/components/navigation/top-navigation";

const ReadLaterPage = () => (
  <div className="flex flex-col gap-4">
    <TopNavigation
      segments={[{ name: "Feeds", href: "/feed" }]}
      page="Read Later"
    />

    <ArticleView view="readLater" />
  </div>
);

export default ReadLaterPage;

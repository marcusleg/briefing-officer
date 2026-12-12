import FeedTitle from "@/app/feed/feed-title";
import ArticleList from "@/components/article/article-list";
import TopNavigation from "@/components/navigation/top-navigation";
import Typography from "@/components/ui/typography";
import { listArticles } from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";

const ReadLaterPage = async () => {
  const userId = await getUserId();

  const { articles } = await listArticles(userId, "readLater");

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation
        segments={[{ name: "Feeds", href: "/feed" }]}
        page="Read Later"
      />

      <FeedTitle title="Read Later" count={articles.length} />

      {articles.length > 0 ? (
        <ArticleList articles={articles} />
      ) : (
        <Typography
          variant="p"
          className="text-muted-foreground my-8 text-center text-lg"
        >
          Congratulations! Your read later list is empty.
        </Typography>
      )}
    </div>
  );
};

export default ReadLaterPage;

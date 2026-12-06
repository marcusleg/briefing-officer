import ArticleList from "@/components/article/article-list";
import ArticlePager from "@/components/article/article-pager";
import TopNavigation from "@/components/navigation/top-navigation";
import Typography from "@/components/ui/typography";
import {
  listArticles,
  type PageRequest,
} from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";
import FeedTitle from "../feed-title";

interface StarredPageProps {
  searchParams: Promise<PageRequest>;
}

const StarredPage = async (props: StarredPageProps) => {
  const page = await props.searchParams;
  const userId = await getUserId();

  const { articles, total, older, newer } = await listArticles(
    userId,
    "starred",
    { page },
  );

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation
        segments={[{ name: "Feeds", href: "/feed" }]}
        page="Starred"
      />

      <FeedTitle title="Starred" articleCount={total} />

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
            You haven&apos;t starred any articles yet.
          </Typography>
        )}
      </div>
    </div>
  );
};

export default StarredPage;

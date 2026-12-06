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

interface ArchivePageProps {
  searchParams: Promise<PageRequest>;
}

const ArchivePage = async (props: ArchivePageProps) => {
  const page = await props.searchParams;
  const userId = await getUserId();

  const { articles, total, older, newer } = await listArticles(
    userId,
    "archived",
    { page },
  );

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation
        segments={[{ name: "Feeds", href: "/feed" }]}
        page="Archive"
      />

      <FeedTitle title="Archive" articleCount={total} />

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
            You haven&apos;t archived any articles yet.
          </Typography>
        )}
      </div>
    </div>
  );
};

export default ArchivePage;

import FeedTitle from "@/app/feed/feed-title";
import ArticleList from "@/components/article/article-list";
import TopNavigation from "@/components/navigation/top-navigation";
import prisma from "@/lib/prismaClient";
import { listedArticleInclude } from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";

const ArticleSearchResultsPage = async ({
  searchParams,
}: {
  searchParams: Promise<{ q: string }>;
}) => {
  const query = (await searchParams).q;

  const userId = await getUserId();

  const where = {
    AND: [
      { userId: { equals: userId } },
      {
        OR: [
          { title: { contains: query } },
          { scrape: { textContent: { contains: query } } },
        ],
      },
    ],
  };

  const articleCount = await prisma.article.count({ where });

  const articles = await prisma.article.findMany({
    include: listedArticleInclude,
    where,
    take: 20,
    orderBy: {
      publicationDate: "desc",
    },
  });

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation
        segments={[{ name: "Feeds", href: "/feed" }]}
        page="Search Results"
      />

      <FeedTitle title="Search Results" articleCount={articleCount} />

      {/* A new query is a new list: without the key the mounted list would
          hold every result behind "Show N new articles". */}
      <ArticleList key={query} articles={articles} />
    </div>
  );
};

export default ArticleSearchResultsPage;

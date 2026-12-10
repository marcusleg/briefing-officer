import DeleteCategoryButton from "@/app/feed/category/[categoryId]/delete-category-button";
import DismissOlderCategoryButton from "@/app/feed/category/[categoryId]/dismiss-older-button";
import EditCategoryButton from "@/app/feed/category/[categoryId]/edit-category-button";
import RefreshCategoryButton from "@/app/feed/category/[categoryId]/refresh-category-button";
import FeedTitle from "@/app/feed/feed-title";
import NoUnreadArticles from "@/app/feed/no-unread-articles";
import ReadLaterHeading from "@/app/feed/read-later-heading";
import ArticleList from "@/components/article/article-list";
import PrototypeHeading from "@/components/feed-management-prototype/heading";
import TopNavigation from "@/components/navigation/top-navigation";
import prisma from "@/lib/prismaClient";
import { listArticles } from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";
import { notFound } from "next/navigation";

interface FeedCategoryProps {
  params: Promise<{ categoryId: string }>;
}

const FeedCategory = async ({ params }: FeedCategoryProps) => {
  const categoryId = parseInt((await params).categoryId);

  const userId = await getUserId();

  const category = await prisma.feedCategory.findUnique({
    where: {
      id: categoryId,
      userId,
    },
  });

  if (!category) {
    return notFound();
  }

  const { articles } = await listArticles(userId, "inbox", {
    scope: { categoryId },
  });

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation
        segments={[{ name: "Feeds", href: "/feed" }]}
        page={category.name}
      />

      <PrototypeHeading
        category={category}
        articleCount={articles.length}
        today={
          <div className="flex flex-col gap-2 xl:flex-row">
            <FeedTitle title={category.name} articleCount={articles.length} />

            <div className="grow" />

            <div className="flex flex-row flex-wrap items-center gap-2">
              <RefreshCategoryButton categoryId={categoryId} />
              <DismissOlderCategoryButton
                disabled={articles.length === 0}
                categoryId={categoryId}
              />
              <EditCategoryButton category={category} />
              <DeleteCategoryButton category={category} />
            </div>
          </div>
        }
      />

      {articles.length > 0 ? (
        <ArticleList
          articles={articles}
          readLaterHeading={<ReadLaterHeading />}
        />
      ) : (
        <NoUnreadArticles />
      )}
    </div>
  );
};

export default FeedCategory;

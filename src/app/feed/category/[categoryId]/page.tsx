import ArticleView from "@/app/feed/article-view";
import DismissOlderButton from "@/app/feed/dismiss-older-button";
import FeedTitle from "@/app/feed/feed-title";
import RefreshButton from "@/app/feed/refresh-button";
import TopNavigation from "@/components/navigation/top-navigation";
import prisma from "@/lib/prismaClient";
import { countArticles } from "@/lib/repository/articleRepository";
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

  // Dismiss older acts on unread articles.
  const canDismiss =
    (await countArticles(userId, "unread", { categoryId })) > 0;

  return (
    <div className="flex flex-col gap-4">
      <TopNavigation
        segments={[{ name: "Feeds", href: "/feed" }]}
        page={category.name}
      />

      <div className="flex flex-col gap-2 xl:flex-row">
        <FeedTitle title={category.name} />

        <div className="grow" />

        <div className="flex flex-row flex-wrap items-center gap-2">
          <DismissOlderButton disabled={!canDismiss} scope={{ categoryId }} />
          <RefreshButton scope={{ categoryId }} />
        </div>
      </div>

      <ArticleView view="inbox" scope={{ categoryId }} />
    </div>
  );
};

export default FeedCategory;

"use client";

import ArticleCardActions from "@/components/article/article-card-actions";
import type { CardArticle } from "@/lib/repository/articleRepository";
import { useRouter } from "next/navigation";

const ArticleSubpageActions = ({
  article,
  currentPage,
}: {
  article: CardArticle;
  currentPage: "text-summary";
}) => {
  const router = useRouter();

  return (
    <ArticleCardActions
      article={article}
      currentPage={currentPage}
      onAfterDismiss={() => router.back()}
    />
  );
};

export default ArticleSubpageActions;

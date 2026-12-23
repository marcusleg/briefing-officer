"use client";

import ArticleCardActions from "@/components/article/article-card-actions";
import { useNotInterested } from "@/components/article/triage";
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
  const notInterested = useNotInterested(article);

  return (
    <ArticleCardActions
      article={article}
      notInterested={notInterested}
      currentPage={currentPage}
      onAfterDismiss={() => router.back()}
    />
  );
};

export default ArticleSubpageActions;

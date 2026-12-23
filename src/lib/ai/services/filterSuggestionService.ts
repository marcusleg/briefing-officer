"use server";

import { writeFilterSuggestions } from "@/lib/ai/filterSuggestions";
import { keywordsOfKind } from "@/lib/feedFilters";
import prisma from "@/lib/prismaClient";
import { getUserId } from "@/lib/repository/userRepository";

export const suggestFilterKeywords = async (articleId: number) => {
  const article = await prisma.article.findFirstOrThrow({
    include: { feed: { include: { filters: true } }, lead: true },
    where: { id: articleId, userId: await getUserId() },
  });

  const { filters } = article.feed;

  return writeFilterSuggestions({
    userId: article.userId,
    articleId,
    title: article.title,
    leadOrDescription: article.lead?.text ?? article.description ?? "",
    existingDisinterests: keywordsOfKind(filters, "DISINTEREST"),
    existingInterests: keywordsOfKind(filters, "INTEREST"),
  });
};

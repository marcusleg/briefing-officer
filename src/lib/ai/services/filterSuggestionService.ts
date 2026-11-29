"use server";

import { writeFilterSuggestions } from "@/lib/ai/filterSuggestions";
import prisma from "@/lib/prismaClient";
import { getUserId } from "@/lib/repository/userRepository";

export const suggestFilterKeywords = async (articleId: number) => {
  const article = await prisma.article.findFirstOrThrow({
    include: { feed: { include: { filters: true } }, lead: true },
    where: { id: articleId, userId: await getUserId() },
  });

  const filtersOfKind = (kind: "INTEREST" | "DISINTEREST") =>
    article.feed.filters
      .filter((filter) => filter.kind === kind)
      .map((filter) => filter.text);

  return writeFilterSuggestions({
    userId: article.userId,
    articleId,
    title: article.title,
    summary: article.lead?.text ?? article.description ?? "",
    existingDisinterests: filtersOfKind("DISINTEREST"),
    existingInterests: filtersOfKind("INTEREST"),
  });
};

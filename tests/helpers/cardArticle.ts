import type { CardArticle } from "@/lib/repository/articleRepository";

/** An unread article with a lead, as the article repository returns it. */
export const cardArticle = (
  overrides: Partial<CardArticle> = {},
): CardArticle => ({
  id: 1,
  title: "Test article",
  link: "https://example.com/article",
  commentsLink: null,
  publicationDate: new Date("2026-09-01T00:00:00Z"),
  status: "UNREAD",
  starred: false,
  filterReason: null,
  feed: { id: 1, title: "Feed" },
  author: null,
  lead: "Test lead",
  hasText: true,
  readingTime: "1 min read",
  ...overrides,
});

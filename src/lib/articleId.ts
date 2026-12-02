import { isDatabaseId, MAX_DATABASE_ID } from "@/lib/databaseId";

/** The largest id an article can have. */
export const MAX_ARTICLE_ID = MAX_DATABASE_ID;

/** Whether a value can be an article's id. */
export const isArticleId = isDatabaseId;

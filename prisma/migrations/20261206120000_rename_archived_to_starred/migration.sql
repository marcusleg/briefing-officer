-- Renames the column in place, so every article keeps its mark.
ALTER TABLE "Article" RENAME COLUMN "archived" TO "starred";

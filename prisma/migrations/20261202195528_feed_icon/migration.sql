-- AlterTable
ALTER TABLE "Feed" ADD COLUMN "iconCheckedAt" DATETIME;

-- CreateTable
CREATE TABLE "FeedIcon" (
    "feedId" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "data" BLOB NOT NULL,
    "type" TEXT NOT NULL,
    CONSTRAINT "FeedIcon_feedId_fkey" FOREIGN KEY ("feedId") REFERENCES "Feed" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

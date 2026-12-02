import { buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Feed } from "@/generated/prisma/client";
import { countArticles } from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";
import { CheckCircle, NewspaperIcon } from "lucide-react";
import Link from "next/link";

interface NoUnreadArticlesProps {
  feed: Feed;
}

const NoUnreadArticles = async ({ feed }: NoUnreadArticlesProps) => {
  const userId = await getUserId();
  // This feed's inbox is empty, so everything in the inbox is another feed's.
  const otherFeedsCount = await countArticles(userId, "inbox");

  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <CheckCircle />
        </EmptyMedia>
        <EmptyTitle>All caught up!</EmptyTitle>
        <EmptyDescription>
          You&apos;ve gone through all {feed.title} articles. Great job staying
          informed!
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        {otherFeedsCount > 0 && (
          <>
            <span className="block">
              You have {otherFeedsCount} article
              {otherFeedsCount !== 1 ? "s" : ""} waiting in your other feeds.
            </span>
            <Link
              href="/feed"
              className={buttonVariants({ variant: "outline" })}
            >
              <NewspaperIcon />
              Go to All Feeds
            </Link>
          </>
        )}

        <p className="text-muted-foreground text-xs">
          New articles will appear here as this feed updates
        </p>
      </EmptyContent>
    </Empty>
  );
};

export default NoUnreadArticles;

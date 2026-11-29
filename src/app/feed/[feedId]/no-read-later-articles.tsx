import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Feed } from "@/generated/prisma/client";
import { BookmarkIcon } from "lucide-react";

interface NoReadLaterArticlesProps {
  feed: Feed;
}

const NoReadLaterArticles = ({ feed }: NoReadLaterArticlesProps) => {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <BookmarkIcon />
        </EmptyMedia>
        <EmptyTitle>Nothing saved for later</EmptyTitle>
        <EmptyDescription>
          No {feed.title} articles are waiting in Read Later.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
};

export default NoReadLaterArticles;

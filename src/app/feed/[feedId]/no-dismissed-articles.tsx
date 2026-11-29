import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Feed } from "@/generated/prisma/client";
import { HistoryIcon } from "lucide-react";

interface NoDismissedArticlesProps {
  feed: Feed;
}

const NoDismissedArticles = ({ feed }: NoDismissedArticlesProps) => {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <HistoryIcon />
        </EmptyMedia>
        <EmptyTitle>Nothing dismissed yet</EmptyTitle>
        <EmptyDescription>
          No {feed.title} articles have been dismissed.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
};

export default NoDismissedArticles;

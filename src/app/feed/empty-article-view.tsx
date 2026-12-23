import { buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import prisma from "@/lib/prismaClient";
import {
  countArticles,
  type ArticleView,
} from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";
import { articleCount } from "@/lib/utils";
import {
  BookmarkIcon,
  CheckCircle,
  HistoryIcon,
  NewspaperIcon,
  SearchIcon,
  ShieldCheckIcon,
  StarIcon,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

/** The lists of articles that pages show: article views and search results. */
export type ListedView = Exclude<ArticleView, "unread"> | "search";

interface EmptyState {
  icon: LucideIcon;
  title: string;
  description: string;
  /** Where to find other articles, or when to expect some here. */
  content?: ReactNode;
}

interface EmptyStateContext {
  /** The feed the view is narrowed to, if it is. */
  feed?: { title: string };
  /** How many Read Later articles the page lists below the empty state. */
  readLaterCount: number;
}

/** What each view says when it has nothing to list, by what narrows it. */
const emptyStates: Record<
  ListedView,
  (context: EmptyStateContext) => EmptyState
> = {
  inbox: ({ feed, readLaterCount }) => ({
    icon: CheckCircle,
    title: "All caught up!",
    description: feed
      ? `You've gone through all ${feed.title} articles. Great job staying informed!`
      : "You've gone through all your unread articles. Great job staying informed!",
    content: feed ? (
      <>
        <UnreadInOtherFeeds />
        <Footnote>New articles will appear here as this feed updates</Footnote>
      </>
    ) : (
      <>
        {readLaterCount > 0 && (
          <span className="block">
            {readLaterCount === 1
              ? "The article you saved for later is waiting below."
              : `The ${readLaterCount} articles you saved for later are waiting below.`}
          </span>
        )}
        <Footnote>New articles will appear here as your feeds update</Footnote>
      </>
    ),
  }),
  readLater: ({ feed }) => ({
    icon: BookmarkIcon,
    title: "Nothing saved for later",
    description: feed
      ? `No ${feed.title} articles are waiting in Read Later.`
      : "Congratulations! Your read later list is empty.",
  }),
  starred: () => ({
    icon: StarIcon,
    title: "Nothing starred yet",
    description: "You haven't starred any articles yet.",
  }),
  history: ({ feed }) => ({
    icon: HistoryIcon,
    title: "Nothing dismissed yet",
    description: feed
      ? `No ${feed.title} articles have been dismissed.`
      : "Articles you dismiss will appear here.",
  }),
  filtered: ({ feed }) => ({
    icon: ShieldCheckIcon,
    title: "Nothing filtered out",
    description: feed
      ? `No ${feed.title} articles have been filtered or marked as not interesting.`
      : "Nothing has been held back from you yet — neither by your interest profiles nor by your own Not interested calls.",
  }),
  all: ({ feed }) => ({
    icon: NewspaperIcon,
    title: "No articles yet",
    description: feed
      ? `There are no ${feed.title} articles to show.`
      : "There are no articles to show.",
    content: (
      <Footnote>
        New articles will appear here as{" "}
        {feed ? "this feed updates" : "your feeds update"}
      </Footnote>
    ),
  }),
  search: () => ({
    icon: SearchIcon,
    title: "No articles found",
    description: "None of your articles match this search.",
  }),
};

const Footnote = ({ children }: { children: ReactNode }) => (
  <p className="text-muted-foreground text-xs">{children}</p>
);

/**
 * Points from a feed with nothing unread to the unread articles of the
 * reader's other feeds, if there are any.
 */
const UnreadInOtherFeeds = async () => {
  // The feed has nothing unread, so every unread article is another feed's.
  const count = await countArticles(await getUserId(), "unread");
  if (count === 0) {
    return null;
  }

  return (
    <>
      <span className="block">
        You have {articleCount(count)} waiting in your other feeds.
      </span>
      <Link href="/feed" className={buttonVariants({ variant: "outline" })}>
        <NewspaperIcon />
        Go to All Feeds
      </Link>
    </>
  );
};

interface EmptyArticleViewProps {
  view: ListedView;
  /** The reader's own feed the view is narrowed to, if it is. */
  feedId?: number;
  /** How many Read Later articles the page lists below the empty state. */
  readLaterCount: number;
}

/** Takes the place of a view's articles when there are none. */
const EmptyArticleView = async ({
  view,
  feedId,
  readLaterCount,
}: EmptyArticleViewProps) => {
  const feed =
    feedId === undefined
      ? undefined
      : await prisma.feed.findUniqueOrThrow({
          select: { title: true },
          where: { id: feedId, userId: await getUserId() },
        });
  const {
    icon: Icon,
    title,
    description,
    content,
  } = emptyStates[view]({ feed, readLaterCount });

  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {content && <EmptyContent>{content}</EmptyContent>}
    </Empty>
  );
};

export default EmptyArticleView;

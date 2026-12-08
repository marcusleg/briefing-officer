"use client";

import SwipeStamp, {
  type StampHandle,
} from "@/components/article/swipe/swipe-stamp";
import SwipeableArticleCard from "@/components/article/swipeable-article-card";
import { useLiveUpdates } from "@/components/live-updates";
import { Button } from "@/components/ui/button";
import type { ArticleStatus } from "@/generated/prisma/client";
import type { ListedArticle } from "@/lib/repository/articleRepository";
import { ArrowUpIcon } from "lucide-react";
import { Fragment, ReactNode, useRef, useState } from "react";
import { useHotkeys } from "react-hotkeys-hook";

interface ArticleListProps {
  articles: ListedArticle[];
  /**
   * Shown above the first Read Later article, separating it from the unread
   * ones. It sits inside the list rather than splitting the page into two
   * lists, so "n" and "p" move straight across the boundary and an article
   * changing group is never mistaken for a new arrival.
   */
  readLaterHeading?: ReactNode;
}

/**
 * The highlighted article, the row it currently occupies, and its status at
 * the time it was highlighted. The status is kept alongside the row so a
 * status change (moving into or out of Read Later) can be told apart from
 * merely shifting position.
 */
interface Selection {
  id: number;
  index: number;
  status: ArticleStatus;
}

/**
 * An article whose card was swiped away, and where its row was then: below
 * the article `above`, or at `row` once that one has gone for good. The card
 * keeps that place while it closes the gap.
 */
interface Swiped {
  article: ListedArticle;
  above: number | undefined;
  row: number;
}

const idsOf = (articles: ListedArticle[]) =>
  articles.map((article) => article.id);

/**
 * Renders the articles it has already shown and holds the rest behind a
 * "Show N new articles" button, so a live refresh never pushes the list
 * around under the reader. Articles already on screen still update in place
 * and disappear when the server stops returning them; new ones below the last
 * article on screen show at once. A card swiped away stays until it has closed
 * its gap.
 */
const ArticleList = ({ articles, readLaterHeading }: ArticleListProps) => {
  const { userRefreshActive } = useLiveUpdates();
  // Selection is by id, not position: showing held articles prepends to the
  // list, and the highlight has to stay on the article the reader chose. Its
  // position and status ride along: position so the highlight can move on
  // when that article goes, status so a move between unread and Read Later
  // (same id, new group) is treated the same way rather than followed.
  const [selection, setSelection] = useState<Selection>();
  const [seenIds, setSeenIds] = useState(() => new Set(idsOf(articles)));
  const [swiped, setSwiped] = useState<ReadonlyMap<number, Swiped>>(
    () => new Map(),
  );
  const stamp = useRef<StampHandle>(null);

  const unseen = articles.filter((article) => !seenIds.has(article.id));
  // Articles below the last one on screen push nothing around, so they show at
  // once: on a paged list, these are the ones moving up from the next page as
  // articles leave this one.
  const lastSeenIndex = articles.findLastIndex((article) =>
    seenIds.has(article.id),
  );
  const trailing =
    lastSeenIndex === -1 ? [] : articles.slice(lastSeenIndex + 1);

  // The reader asked for this refresh, so its articles are what they want to
  // see. Adjusting state during render is React's pattern for deriving state
  // from a prop change without a flash of the intermediate render.
  if (userRefreshActive && unseen.length > 0) {
    setSeenIds(new Set([...seenIds, ...idsOf(unseen)]));
  } else if (trailing.length > 0) {
    setSeenIds(new Set([...seenIds, ...idsOf(trailing)]));
  }

  const visible = articles.filter((article) => seenIds.has(article.id));
  const heldCount = articles.length - visible.length;
  const selectedIndex = visible.findIndex(
    (article) => article.id === selection?.id,
  );
  // The cards swiped away whose articles the server no longer lists go back
  // where they were, until they have closed their gap. A card goes back only
  // once the card above it has, whatever order they were swiped in.
  const listedIds = new Set(idsOf(articles));
  const rows = visible.map((article) => ({ article, unlisted: false }));
  const rowOf = (id: number | undefined) =>
    rows.findIndex((row) => row.article.id === id);
  const unplaced = [...swiped.values()].filter(
    ({ article }) => !listedIds.has(article.id),
  );
  while (unplaced.length > 0) {
    const next = unplaced.findIndex(
      ({ above }) => above === undefined || rowOf(above) !== -1,
    );
    // With every card above gone for good, the first goes back to its row.
    const [{ article, above, row }] = unplaced.splice(Math.max(next, 0), 1);
    let at = Math.min(row, rows.length);
    if (above === undefined) at = 0;
    else if (rowOf(above) !== -1) at = rowOf(above) + 1;
    rows.splice(at, 0, { article, unlisted: true });
  }
  // The heading stays above a Read Later card swiped away until it has gone.
  const firstReadLaterRow = rows.findIndex(
    ({ article }) => article.status === "READ_LATER",
  );
  const visibleIndexOf = new Map(
    visible.map((article, index) => [article.id, index]),
  );

  const keep = (article: ListedArticle, row: number) => {
    setSwiped((previous) =>
      new Map(previous).set(article.id, {
        article,
        above: rows[row - 1]?.article.id,
        row,
      }),
    );
  };

  /** The card swiped away is back in its place. */
  const forgetReturned = (id: number) => {
    setSwiped((previous) => {
      const without = new Map(previous);
      without.delete(id);
      return without;
    });
  };

  /**
   * The card swiped away has closed its gap. Cards that were placed below it
   * move up to the row it was placed below.
   */
  const forgetGone = (id: number) => {
    setSwiped((previous) => {
      const gone = previous.get(id);
      const without = new Map<number, Swiped>();
      for (const [other, swipedAway] of previous) {
        if (other === id) continue;
        without.set(
          other,
          swipedAway.above === id && gone
            ? { ...swipedAway, above: gone.above, row: gone.row }
            : swipedAway,
        );
      }
      return without;
    });
  };

  const showNewArticles = () => {
    setSeenIds(new Set([...seenIds, ...idsOf(articles)]));
  };

  const selectAt = (index: number) => {
    const article = visible[index];
    setSelection(
      article ? { id: article.id, index, status: article.status } : undefined,
    );
  };

  if (selection !== undefined) {
    const sameArticleSameStatus =
      selectedIndex !== -1 &&
      visible[selectedIndex].status === selection.status;

    if (!sameArticleSameStatus) {
      // The selected article left the list (usually dismissed), or it's
      // still there but its status changed — it moved between unread and
      // Read Later. Either way, treat it as if it left its row: hand the
      // highlight to whatever article now occupies that row, so "n" carries
      // on from there instead of dragging the reader's place in triage down
      // into the other group along with the article. Nothing left to
      // highlight clears the selection.
      selectAt(Math.min(selection.index, visible.length - 1));
    } else if (selectedIndex !== selection.index) {
      // The same article, same status, sits on a different row now, because
      // held articles were shown or because something above it left the list.
      setSelection({ ...selection, index: selectedIndex });
    }
  }

  useHotkeys("p", () => {
    if (selectedIndex === -1) {
      return;
    }

    if (selectedIndex === 0) {
      setSelection(undefined);
      return;
    }

    selectAt(selectedIndex - 1);
  });

  useHotkeys("n", () => {
    if (selectedIndex === -1) {
      selectAt(0);
      return;
    }

    if (selectedIndex === visible.length - 1) {
      return;
    }

    selectAt(selectedIndex + 1);
  });

  return (
    // Clipped sideways, so a card swiped off the screen never widens the page.
    // The clip sits a little outside the cards, so it never cuts the selected
    // card's outline.
    <div className="-mx-1 flex flex-col gap-6 overflow-x-clip px-1">
      {heldCount > 0 && (
        <Button
          className="cursor-pointer self-center"
          onClick={showNewArticles}
          variant="outline"
        >
          <ArrowUpIcon className="size-4" />
          Show {heldCount} new {heldCount === 1 ? "article" : "articles"}
        </Button>
      )}

      {rows.map(({ article, unlisted }, row) => {
        const index = visibleIndexOf.get(article.id);
        return (
          <Fragment key={article.id}>
            {row === firstReadLaterRow && readLaterHeading}
            <SwipeableArticleCard
              article={article}
              stamp={stamp}
              unlisted={unlisted}
              onLeave={() => keep(article, row)}
              onReturn={() => forgetReturned(article.id)}
              onGone={() => forgetGone(article.id)}
              onClick={index === undefined ? undefined : () => selectAt(index)}
              selected={index !== undefined && index === selectedIndex}
            />
          </Fragment>
        );
      })}

      <SwipeStamp ref={stamp} />
    </div>
  );
};

export default ArticleList;

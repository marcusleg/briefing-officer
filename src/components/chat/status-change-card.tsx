"use client";

import { loadArticlesForStatusChange } from "@/app/chat/actions";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { statusChangeWording } from "@/lib/ai/chat/toolRegistry";
import type { ChatUIMessage } from "@/lib/ai/chat/tools";
import type { StatusChangeArticle } from "@/lib/repository/chatRepository";
import { articleCount } from "@/lib/utils";
import { useEffect, useState } from "react";

export type StatusChangePart = Extract<
  ChatUIMessage["parts"][number],
  { type: "tool-setArticleStatus" }
>;

const LIST_PREVIEW = 10;

type Lookup =
  | { state: "loading" }
  | { state: "loaded"; articles: StatusChangeArticle[] }
  | { state: "failed" };

const ArticleList = ({ items }: { items: StatusChangeArticle[] }) => {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? items : items.slice(0, LIST_PREVIEW);
  const hidden = items.length - shown.length;

  return (
    <div className="flex flex-col gap-1">
      <ul className="flex flex-col gap-1">
        {shown.map((item) => (
          <li key={item.id} className="flex min-w-0 flex-col">
            <span className="truncate font-medium">{item.title}</span>
            <span className="text-muted-foreground text-xs">
              {`${item.feed} · ${item.published}`}
            </span>
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <Button
          variant="link"
          size="sm"
          className="self-start px-0"
          onClick={() => setExpanded(true)}
        >
          Show {hidden} more
        </Button>
      )}
    </div>
  );
};

/**
 * Records a status change the assistant made: which articles changed, to
 * which status, and how many already had it or were not found. The titles
 * come from the server for the ids that changed; the model's own text never
 * names what the card shows.
 */
const StatusChangeCard = ({
  part,
  answering = false,
}: {
  part: StatusChangePart;
  /** Whether the answer holding this change is still being written. */
  answering?: boolean;
}) => {
  const output = part.state === "output-available" ? part.output : undefined;
  const changedIds =
    output && !("error" in output) ? output.changed.map(({ id }) => id) : [];
  const [lookup, setLookup] = useState<Lookup>({ state: "loading" });

  // Loaded once the change has run; the ids it changed never change after.
  const idsKey = changedIds.join(",");
  useEffect(() => {
    if (!idsKey) {
      return;
    }
    let cancelled = false;
    loadArticlesForStatusChange(idsKey.split(",").map(Number)).then(
      (articles) => !cancelled && setLookup({ state: "loaded", articles }),
      () => !cancelled && setLookup({ state: "failed" }),
    );
    return () => {
      cancelled = true;
    };
  }, [idsKey]);

  if (part.state === "output-error" || (output && "error" in output)) {
    return (
      <Surface>
        <Line>Couldn&apos;t update the articles.</Line>
      </Surface>
    );
  }

  if (!output) {
    return (
      <Surface>
        {answering ? (
          <Line spinner>Updating the articles…</Line>
        ) : (
          <Line>The change was interrupted.</Line>
        )}
      </Surface>
    );
  }

  const words = statusChangeWording(output.status);
  const changed = output.changed.length;
  const nothingFound = changed === 0 && output.alreadyInStatus === 0;

  return (
    <Surface>
      <Line>
        {changed > 0
          ? words.applied(changed)
          : nothingFound
            ? "None of these articles were found"
            : `These articles are ${words.already}`}
      </Line>
      {changed > 0 &&
        (lookup.state === "loaded" ? (
          <ArticleList items={lookup.articles} />
        ) : lookup.state === "failed" ? (
          <p className="text-muted-foreground">
            Couldn&apos;t load these articles.
          </p>
        ) : (
          <Line spinner>Loading the articles…</Line>
        ))}
      {changed > 0 && output.alreadyInStatus > 0 && (
        <p className="text-muted-foreground">
          {output.alreadyInStatus} {words.already}
        </p>
      )}
      {output.notFound > 0 && !nothingFound && (
        <p className="text-muted-foreground">
          {articleCount(output.notFound)} not found
        </p>
      )}
    </Surface>
  );
};

const Surface = ({ children }: { children: React.ReactNode }) => (
  <div className="bg-muted flex flex-col gap-2 rounded-lg border p-3 text-sm">
    {children}
  </div>
);

const Line = ({
  children,
  spinner = false,
}: {
  children: React.ReactNode;
  spinner?: boolean;
}) => (
  <p className="flex items-center gap-2 font-medium">
    {spinner && <Spinner />}
    {children}
  </p>
);

export default StatusChangeCard;

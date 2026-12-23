"use client";
import {
  dismissArticle,
  markArticleAsUnread,
  undoArticleStatusChange,
} from "@/app/feed/article-actions";
import { Button } from "@/components/ui/button";
import { isInInbox } from "@/lib/article";
import type { CardArticle } from "@/lib/repository/articleRepository";
import { CheckIcon, Undo2Icon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

/** Dismisses the article and offers an Undo, as the button and a swipe do. */
export const dismiss = async (article: CardArticle) => {
  const previous = await dismissArticle(article.id);

  toast("Article dismissed", {
    description: <span className="italic">{article.title}</span>,
    action: {
      label: "Undo",
      onClick: () => undoArticleStatusChange(article.id, previous),
    },
  });
};

/**
 * Puts a dismissed or filtered article back in the inbox and offers an Undo,
 * as the button and a swipe do.
 */
export const restore = async (article: CardArticle) => {
  const previous = await markArticleAsUnread(article.id);

  toast("Article restored to your inbox", {
    description: <span className="italic">{article.title}</span>,
    action: {
      label: "Undo",
      onClick: () => undoArticleStatusChange(article.id, previous),
    },
  });
};

const DismissButton = ({
  article,
  className,
  onAfterDismiss,
}: {
  article: CardArticle;
  className?: string;
  onAfterDismiss?: () => void;
}) => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isInbox = isInInbox(article.status);

  const handleDismiss = async () => {
    setIsSubmitting(true);
    await dismiss(article);
    setIsSubmitting(false);
    onAfterDismiss?.();
  };

  const handleRestore = async () => {
    setIsSubmitting(true);
    await restore(article);
    setIsSubmitting(false);
  };

  return (
    <Button
      className={className ?? "cursor-pointer justify-start text-sm"}
      disabled={isSubmitting}
      onClick={isInbox ? handleDismiss : handleRestore}
      variant="secondary"
    >
      {isInbox ? (
        <>
          <CheckIcon className="size-4" />
          Dismiss
        </>
      ) : (
        <>
          <Undo2Icon className="size-4" />
          Restore
        </>
      )}
    </Button>
  );
};

export default DismissButton;

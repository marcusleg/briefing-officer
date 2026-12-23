"use client";
import { triage, triageActionFor } from "@/components/article/triage";
import { Button } from "@/components/ui/button";
import type { CardArticle } from "@/lib/repository/articleRepository";
import { CheckIcon, Undo2Icon } from "lucide-react";
import { useState } from "react";

const FACES = {
  dismiss: { label: "Dismiss", Icon: CheckIcon },
  restore: { label: "Restore", Icon: Undo2Icon },
} as const;

/** One button for Dismiss and Restore, named after what it would do. */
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
  const { label, Icon } = FACES[triageActionFor(article, "dismissOrRestore")];

  const handleClick = async () => {
    setIsSubmitting(true);
    const action = await triage(article, "dismissOrRestore");
    setIsSubmitting(false);
    if (action === "dismiss") onAfterDismiss?.();
  };

  return (
    <Button
      className={className ?? "cursor-pointer justify-start text-sm"}
      disabled={isSubmitting}
      onClick={handleClick}
      variant="secondary"
    >
      <Icon className="size-4" />
      {label}
    </Button>
  );
};

export default DismissButton;

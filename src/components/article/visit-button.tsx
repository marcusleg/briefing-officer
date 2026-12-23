"use client";

import { readNowLink } from "@/components/article/triage";
import { buttonVariants } from "@/components/ui/button";
import type { CardArticle } from "@/lib/repository/articleRepository";
import { cn } from "@/lib/utils";
import { ExternalLink } from "lucide-react";
import Link from "next/link";

interface VisitButtonProps {
  article: CardArticle;
  className?: string;
}

const VisitButton = ({ article, className }: VisitButtonProps) => {
  return (
    <Link
      {...readNowLink(article)}
      className={cn(
        buttonVariants({ variant: "secondary" }),
        className ?? "justify-start text-sm",
      )}
    >
      <ExternalLink className="mr-1 size-4" />
      Read
    </Link>
  );
};

export default VisitButton;

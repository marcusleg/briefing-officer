"use client";

import { buttonVariants } from "@/components/ui/button";
import { Article } from "@/generated/prisma/client";
import { cn } from "@/lib/utils";
import { ExternalLink } from "lucide-react";
import Link from "next/link";

interface VisitButtonProps {
  article: Article;
  className?: string;
}

const VisitButton = ({ article, className }: VisitButtonProps) => {
  return (
    <Link
      href={article.link}
      referrerPolicy="no-referrer"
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

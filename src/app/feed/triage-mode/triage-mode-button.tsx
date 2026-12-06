import { buttonVariants } from "@/components/ui/button";
import type { ArticleScope } from "@/lib/repository/articleRepository";
import { cn } from "@/lib/utils";
import { Layers } from "lucide-react";
import Link from "next/link";

/** Where Triage Mode shows the unread articles of `scope`, or all of them. */
export const triageModeHref = (scope?: ArticleScope) => {
  if (!scope) return "/feed/triage-mode";
  return "feedId" in scope
    ? `/feed/triage-mode?feed=${scope.feedId}`
    : `/feed/triage-mode?category=${scope.categoryId}`;
};

/**
 * Opens Triage Mode on the page's unread articles. Phones only: on larger
 * screens the article list triages by key.
 */
const TriageModeButton = ({ scope }: { scope?: ArticleScope }) => (
  <Link
    href={triageModeHref(scope)}
    className={cn(buttonVariants({ variant: "outline" }), "md:hidden")}
  >
    <Layers className="size-4" />
    <span className="truncate">Triage Mode</span>
  </Link>
);

export default TriageModeButton;

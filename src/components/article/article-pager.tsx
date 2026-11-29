"use client";

import { Button } from "@/components/ui/button";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
} from "@/components/ui/pagination";
import type { PageRequest } from "@/lib/repository/articleRepository";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

interface ArticlePagerProps {
  older?: PageRequest;
  newer?: PageRequest;
}

/**
 * The Newer and Older links below a paged article list, each shown only when
 * there are articles in its direction. A link keeps the page's other search
 * parameters, such as a feed's view.
 */
const ArticlePager = ({ older, newer }: ArticlePagerProps) => {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  if (!older && !newer) {
    return null;
  }

  const hrefOf = (page: PageRequest) => {
    const params = new URLSearchParams(searchParams);
    params.delete("older");
    params.delete("newer");
    for (const [name, cursor] of Object.entries(page)) {
      if (cursor !== undefined) {
        params.set(name, cursor);
      }
    }
    const query = params.toString();
    return query ? `${pathname}?${query}` : pathname;
  };

  return (
    <Pagination>
      <PaginationContent className="gap-2">
        {newer && (
          <PaginationItem>
            <Button asChild variant="outline">
              <Link href={hrefOf(newer)}>
                <ChevronLeftIcon />
                Newer
              </Link>
            </Button>
          </PaginationItem>
        )}
        {older && (
          <PaginationItem>
            <Button asChild variant="outline">
              <Link href={hrefOf(older)}>
                Older
                <ChevronRightIcon />
              </Link>
            </Button>
          </PaginationItem>
        )}
      </PaginationContent>
    </Pagination>
  );
};

export default ArticlePager;

"use client";

// PROTOTYPE (#933): three placements of the Card Stack's entry button,
// switchable via `?entry=heading|topbar|view` on the inbox pages (All Feeds,
// a feed, a category). Phones only, like the Card Stack itself. Each one is
// built from a control the page already has.

import PrototypeSwitcher from "@/components/prototype-switcher";
import { buttonVariants } from "@/components/ui/button";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { Layers } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

const ENTRIES = [
  { key: "heading", name: "Heading row, next to Refresh" },
  { key: "topbar", name: "Top bar icon" },
  { key: "view", name: "View menu (feed pages)" },
];

const useEntry = () => useSearchParams().get("entry") ?? "heading";

/** The inbox page this is, and the stack URL for its unread articles. */
const useStackHref = () => {
  const pathname = usePathname();
  if (pathname === "/feed") return "/feed/card-stack-prototype";
  const feed = pathname.match(/^\/feed\/(\d+)$/);
  if (feed) return `/feed/card-stack-prototype?feed=${feed[1]}`;
  const category = pathname.match(/^\/feed\/category\/(\d+)$/);
  if (category) return `/feed/card-stack-prototype?category=${category[1]}`;
  return null;
};

/**
 * Heading row: an outline button beside Refresh, like the page's other
 * actions. Also the fallback for "view" on pages without a View menu.
 */
export const EntryHeadingButton = ({
  hasViewMenu = false,
}: {
  hasViewMenu?: boolean;
}) => {
  const entry = useEntry();
  const href = useStackHref();
  if (!href) return null;
  if (entry !== "heading" && !(entry === "view" && !hasViewMenu)) return null;

  return (
    <Link
      href={href}
      className={cn(buttonVariants({ variant: "outline" }), "md:hidden")}
    >
      <Layers className="size-4" />
      <span className="truncate">Card Stack</span>
    </Link>
  );
};

/** Top bar: a ghost icon button beside the theme toggle. Hosts the switcher. */
export const EntryTopBar = () => {
  const entry = useEntry();
  const href = useStackHref();
  if (!href) return null;

  return (
    <>
      {entry === "topbar" && (
        <Link
          href={href}
          aria-label="Card Stack"
          className={cn(
            buttonVariants({ variant: "ghost", size: "icon" }),
            "md:hidden",
          )}
        >
          <Layers className="size-4" />
        </Link>
      )}
      <PrototypeSwitcher param="entry" variants={ENTRIES} current={entry} />
    </>
  );
};

/** View menu: an item below the article views, on feed pages. */
export const EntryViewMenuItem = () => {
  const entry = useEntry();
  const href = useStackHref();
  const router = useRouter();
  if (!href || entry !== "view") return null;

  return (
    <div className="md:hidden">
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => router.push(href)}>
        <Layers className="mr-2 size-4" />
        Card Stack
      </DropdownMenuItem>
    </div>
  );
};

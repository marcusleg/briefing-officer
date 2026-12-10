"use client";

// PROTOTYPE for #949, throwaway. See variant.tsx.

import EditFeedDialog from "@/app/feed/[feedId]/edit-feed-dialog";
import FeedViewButton from "@/app/feed/[feedId]/feed-view-button";
import { feedViewOptions } from "@/app/feed/[feedId]/feed-views";
import FeedTitle from "@/app/feed/feed-title";
import AddCategoryDialog from "@/components/category/add-category-dialog";
import { useVariant } from "@/components/feed-management-prototype/variant";
import IntlRelativeTime from "@/components/intl-relative-time";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Feed, FeedCategory } from "@/generated/prisma/client";
import { cn } from "@/lib/utils";
import {
  CheckIcon,
  ChevronDownIcon,
  EllipsisIcon,
  PencilIcon,
  RotateCwIcon,
  TrashIcon,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

interface HeadingProps {
  feed?: Feed;
  category?: FeedCategory;
  articleCount: number;
  /** Today's heading, rendered by the page. */
  today: React.ReactNode;
}

const stub = (what: string) => () =>
  toast.message(`Prototype: this would ${what}.`);

const dismissOptions = [
  "All articles",
  "Older than one day",
  "Older than two days",
  "Older than three days",
  "Older than one week",
  "Older than two weeks",
];

const DismissItems = () =>
  dismissOptions.map((label) => (
    <DropdownMenuItem
      key={label}
      onClick={stub(`dismiss: ${label.toLowerCase()}`)}
    >
      {label}
    </DropdownMenuItem>
  ));

const DismissButton = ({ disabled }: { disabled: boolean }) => (
  <DropdownMenu>
    <DropdownMenuTrigger
      disabled={disabled}
      render={<Button disabled={disabled} variant="outline" />}
    >
      <CheckIcon />
      Dismiss
      <ChevronDownIcon />
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start">
      <DismissItems />
    </DropdownMenuContent>
  </DropdownMenu>
);

const EditDialog = ({
  feed,
  category,
  open,
  setOpen,
}: Pick<HeadingProps, "feed" | "category"> & {
  open: boolean;
  setOpen: (open: boolean) => void;
}) =>
  feed ? (
    <EditFeedDialog feed={feed} open={open} setIsDialogOpen={setOpen} />
  ) : (
    <AddCategoryDialog
      editCategory={category}
      open={open}
      setIsDialogOpen={setOpen}
    />
  );

/** The "…" menu. `children` are the items above Edit and Delete. */
export const ManageMenu = ({
  feed,
  category,
  variant = "outline",
  children,
}: Pick<HeadingProps, "feed" | "category"> & {
  variant?: "outline" | "ghost";
  children?: React.ReactNode;
}) => {
  const [editing, setEditing] = useState(false);
  const noun = feed ? "Feed" : "Category";
  const name = feed?.title ?? category?.name;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              aria-label={`More actions for ${name}`}
              size="icon"
              variant={variant}
            />
          }
        >
          <EllipsisIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          {children}
          <DropdownMenuItem onClick={() => setEditing(true)}>
            <PencilIcon />
            Edit {noun}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={stub(`ask to confirm, then delete ${name}`)}
            variant="destructive"
          >
            <TrashIcon />
            Delete {noun}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <EditDialog
        feed={feed}
        category={category}
        open={editing}
        setOpen={setEditing}
      />
    </>
  );
};

/** A row's actions on the Manage Feeds page: a "…" menu or two icons. */
export const ManageRowActions = ({
  feed,
  category,
}: Pick<HeadingProps, "feed" | "category">) => {
  const variant = useVariant();
  const [editing, setEditing] = useState(false);
  const name = feed?.title ?? category?.name;

  if (!variant.startsWith("manage-icons")) {
    return <ManageMenu feed={feed} category={category} variant="ghost" />;
  }

  return (
    <div className="flex shrink-0">
      <Button
        aria-label={`Edit ${name}`}
        onClick={() => setEditing(true)}
        size="icon"
        variant="ghost"
      >
        <PencilIcon />
      </Button>
      <Button
        aria-label={`Delete ${name}`}
        onClick={stub(`ask to confirm, then delete ${name}`)}
        size="icon"
        variant="ghost"
      >
        <TrashIcon />
      </Button>
      <EditDialog
        feed={feed}
        category={category}
        open={editing}
        setOpen={setEditing}
      />
    </div>
  );
};

const VariantMenu = ({ feed, category, articleCount }: HeadingProps) => (
  <div className="flex flex-col gap-2 xl:flex-row">
    <FeedTitle
      title={feed?.title ?? category?.name ?? ""}
      articleCount={articleCount}
      lastUpdated={feed?.lastFetched}
    />
    <div className="grow" />
    <div className="flex items-center gap-2">
      {feed && <FeedViewButton />}
      <DismissButton disabled={articleCount === 0} />
      <ManageMenu feed={feed} category={category}>
        <DropdownMenuItem onClick={stub("refresh")}>
          <RotateCwIcon />
          Refresh
        </DropdownMenuItem>
      </ManageMenu>
    </div>
  </div>
);

const VariantTabs = ({ feed, category, articleCount }: HeadingProps) => {
  const show = useSearchParams().get("show") ?? "unread";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-2">
        <h2 className="min-w-0 grow text-3xl font-bold tracking-tight">
          {feed?.title ?? category?.name}
        </h2>
        <ManageMenu feed={feed} category={category} variant="ghost">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Dismiss</DropdownMenuLabel>
            <DismissItems />
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
        </ManageMenu>
      </div>

      <div className="text-muted-foreground flex items-center gap-2 text-sm">
        <span>{articleCount} articles</span>
        {feed && (
          <>
            <span>•</span>
            <span>
              Updated <IntlRelativeTime date={feed.lastFetched} />
            </span>
          </>
        )}
        <Button
          aria-label="Refresh"
          onClick={stub("refresh")}
          size="icon"
          variant="ghost"
        >
          <RotateCwIcon />
        </Button>
      </div>

      {feed && (
        <nav
          aria-label="Show articles"
          className="flex [scrollbar-width:none] overflow-x-auto border-b"
        >
          {feedViewOptions.map((option) => (
            <Link
              aria-current={option.show === show ? "page" : undefined}
              className={cn(
                "border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap",
                option.show === show
                  ? "border-primary text-foreground"
                  : "text-muted-foreground hover:text-foreground border-transparent",
              )}
              href={`?show=${option.show}`}
              key={option.show}
            >
              {option.show === "all" ? "All" : option.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
};

const VariantManage = ({ feed, category, articleCount }: HeadingProps) => {
  return (
    <div className="flex flex-col gap-2 xl:flex-row">
      <FeedTitle
        title={feed?.title ?? category?.name ?? ""}
        articleCount={articleCount}
        lastUpdated={feed?.lastFetched}
      />
      <div className="grow" />
      <div className="flex items-center gap-2">
        {feed && <FeedViewButton />}
        <DismissButton disabled={articleCount === 0} />
        <Button
          aria-label="Refresh"
          onClick={stub("refresh")}
          size="icon"
          variant="outline"
        >
          <RotateCwIcon />
        </Button>
      </div>
    </div>
  );
};

const PrototypeHeading = (props: HeadingProps) => {
  const variant = useVariant();

  return variant === "menu" ? (
    <VariantMenu {...props} />
  ) : variant === "tabs" ? (
    <VariantTabs {...props} />
  ) : variant.startsWith("manage") ? (
    <VariantManage {...props} />
  ) : (
    props.today
  );
};

export default PrototypeHeading;

"use client";

import { refreshCategoryFeeds, refreshFeed } from "@/app/feed/actions";
import { REFRESH_STARTED_MESSAGE } from "@/app/feed/refresh-all-feeds-button";
import { useLiveUpdates } from "@/components/live-updates";
import { Button } from "@/components/ui/button";
import type { ArticleScope } from "@/lib/repository/articleRepository";
import { LoaderCircle, RotateCw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

interface RefreshButtonProps {
  scope: ArticleScope;
}

const RefreshButton = ({ scope }: RefreshButtonProps) => {
  const { noteUserRefresh } = useLiveUpdates();
  const [refreshInProgress, setRefreshInProgress] = useState(false);

  const handleClick = async () => {
    setRefreshInProgress(true);
    try {
      await ("feedId" in scope
        ? refreshFeed(scope.feedId)
        : refreshCategoryFeeds(scope.categoryId));
      noteUserRefresh();
      toast.message(REFRESH_STARTED_MESSAGE);
    } catch {
      const target = "feedId" in scope ? "feed" : "category";
      toast.error(`An error occurred refreshing this ${target}.`, {
        description: "Please check the server logs to learn more.",
      });
    } finally {
      setRefreshInProgress(false);
    }
  };

  return (
    <Button
      aria-label="Refresh"
      className="cursor-pointer"
      disabled={refreshInProgress}
      onClick={handleClick}
      size="icon"
      variant="outline"
    >
      {refreshInProgress ? (
        <LoaderCircle className="animate-spin" />
      ) : (
        <RotateCw />
      )}
    </Button>
  );
};

export default RefreshButton;

"use client";

import { loadFeedDashboard } from "@/app/feed/actions";
import StackedBarChart from "@/app/feed/stacked-bar-chart";
import TokenUsageChart from "@/app/feed/token-usage-chart";
import UnreadArticlesPieChart from "@/app/feed/unread-articles-pie-chart";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useIsMobile } from "@/hooks/use-mobile";
import { buildFeedPalette } from "@/lib/charts/palette";
import type { FeedDashboard } from "@/lib/repository/statsRepository";
import { ArticlesPerFeedData } from "@/lib/repository/statsTransforms";
import { useEffect, useMemo, useState } from "react";

export enum DateRangePreset {
  Last7Days = "Last 7 Days",
  Last30Days = "Last 30 Days",
  Last3Months = "Last 3 Months",
}

interface DateRange {
  from: Date;
  to: Date;
}

const getDateRangeFromPreset = (preset: DateRangePreset): DateRange => {
  const to = new Date();
  const from = new Date();

  switch (preset) {
    case DateRangePreset.Last7Days:
      from.setDate(to.getDate() - 7);
      break;
    case DateRangePreset.Last30Days:
      from.setDate(to.getDate() - 30);
      break;
    case DateRangePreset.Last3Months:
      from.setMonth(to.getMonth() - 3);
      break;
  }

  return { from, to };
};

const Dashboard = () => {
  const isMobile = useIsMobile();

  const [selectedRange, setSelectedRange] = useState<DateRangePreset>(
    DateRangePreset.Last7Days,
  );

  // The previous range's figures stay up while the next range loads, so
  // switching ranges never drops the charts back to their skeletons.
  const [dashboard, setDashboard] = useState<FeedDashboard>();

  useEffect(() => {
    const { from, to } = getDateRangeFromPreset(selectedRange);
    let current = true;

    loadFeedDashboard(from, to).then((data) => {
      if (current) setDashboard(data);
    });

    return () => {
      current = false;
    };
  }, [selectedRange]);

  // One color per feed for the whole row of charts. Deriving it per chart from
  // that chart's own series would give the same feed a different color in each
  // of them, since a feed with no rows drops out of one chart's series but not
  // another's.
  const feedConfig = useMemo(
    () => buildFeedPalette(dashboard?.feeds ?? []),
    [dashboard?.feeds],
  );

  const feedSeries = (data?: ArticlesPerFeedData) =>
    data && { rows: data.rows, keys: data.feedKeys };

  const articlesPerDay = (data?: ArticlesPerFeedData) =>
    data && `${data.dailyAverage.toFixed(2)} articles per day`;

  return (
    <>
      {!isMobile && (
        <ToggleGroup
          className="mx-auto"
          onValueChange={(value) =>
            setSelectedRange(value[0] as DateRangePreset)
          }
          value={[selectedRange]}
          variant="outline"
        >
          {Object.values(DateRangePreset).map((range) => (
            <ToggleGroupItem key={range} value={range}>
              {range}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      )}

      {/*
        Five charts across two breakpoints: a six-column grid fits three per row
        (`col-span-2` each), and starting the fourth card at column 2 centers the
        two-card second row instead of leaving it hanging on the left. From 2xl
        the row is wide enough to hold all five side by side.
      */}
      <div className="mx-auto hidden w-full max-w-7xl grid-cols-1 gap-4 md:grid md:grid-cols-6 2xl:max-w-[96rem] 2xl:grid-cols-5">
        <div className="md:col-span-2 2xl:col-span-1 [&>*]:h-full">
          <UnreadArticlesPieChart
            config={feedConfig}
            chartData={dashboard?.unreadPerFeed}
            oldestUnread={dashboard?.oldestUnread}
          />
        </div>
        <div className="md:col-span-2 2xl:col-span-1 [&>*]:h-full">
          <TokenUsageChart data={dashboard?.tokenUsage} />
        </div>
        <div className="md:col-span-2 2xl:col-span-1 [&>*]:h-full">
          <StackedBarChart
            title="Daily New Articles"
            description="Number of new articles that appeared in your feed each day, split by the feed they came from"
            config={feedConfig}
            data={feedSeries(dashboard?.newArticles)}
            footer={articlesPerDay(dashboard?.newArticles)}
          />
        </div>
        <div className="md:col-span-2 md:col-start-2 2xl:col-span-1 2xl:col-start-auto [&>*]:h-full">
          <StackedBarChart
            title="Your Daily Activity"
            description="Number of articles you dismissed each day, split by the feed they came from"
            config={feedConfig}
            data={feedSeries(dashboard?.dismissedArticles)}
            footer={articlesPerDay(dashboard?.dismissedArticles)}
          />
        </div>
        <div className="md:col-span-2 2xl:col-span-1 [&>*]:h-full">
          <StackedBarChart
            title="Filtered Articles"
            description="Number of articles that never reached you each day, filtered by your keywords or marked Not Interested, split by the feed they came from"
            config={feedConfig}
            data={feedSeries(dashboard?.filteredArticles)}
            footer={articlesPerDay(dashboard?.filteredArticles)}
          />
        </div>
      </div>
    </>
  );
};

export default Dashboard;

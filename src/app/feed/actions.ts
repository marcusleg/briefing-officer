"use server";

import { getFeedDashboard } from "@/lib/repository/statsRepository";
import { getUserId } from "@/lib/repository/userRepository";

/** Everything the feed dashboard shows for the signed-in reader's range. */
export const loadFeedDashboard = async (from: Date, to: Date) =>
  getFeedDashboard(await getUserId(), from, to);

import { getFeedIcon } from "@/lib/repository/feedRepository";
import { getRouteReader } from "@/lib/routeReader";

/**
 * Serves a feed's icon to the reader who owns the feed. Icons come from
 * websites, so an SVG could carry script: `nosniff` and a sandboxing CSP keep
 * it inert when opened directly, and an <img> never runs it. `FeedIcon` adds
 * the icon's check time to the URL, so a new icon gets a new URL and the
 * response can be cached for as long as the lookup interval.
 */
export const GET = async (
  _request: Request,
  { params }: { params: Promise<{ feedId: string }> },
) => {
  const { userId, refusal } = await getRouteReader(null);
  if (refusal) {
    return refusal;
  }

  const icon = await getFeedIcon(userId, Number((await params).feedId));
  if (!icon) {
    return new Response(null, { status: 404 });
  }

  return new Response(icon.data, {
    status: 200,
    headers: {
      "Content-Type": icon.type,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "Cache-Control": "private, max-age=2592000, immutable",
    },
  });
};

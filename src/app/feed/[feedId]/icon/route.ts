import { auth } from "@/lib/auth";
import { getFeedIcon } from "@/lib/repository/feedRepository";
import { headers } from "next/headers";

/**
 * Serves a feed's icon to the reader who owns the feed. Icons come from
 * websites, so an SVG could carry script: `nosniff` and a sandboxing CSP keep
 * it inert when opened directly, and an <img> never runs it. The sidebar adds
 * the icon's check time to the URL, so a new icon gets a new URL and the
 * response can be cached for as long as the lookup interval.
 */
export const GET = async (
  _request: Request,
  { params }: { params: Promise<{ feedId: string }> },
) => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return new Response(null, { status: 401 });
  }

  const icon = await getFeedIcon(
    session.user.id,
    Number((await params).feedId),
  );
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

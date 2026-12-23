import { exportOpml } from "@/lib/repository/opmlRepository";
import { getRouteReader } from "@/lib/routeReader";

export const GET = async () => {
  // The Export OPML link has `download`, so the browser saves whatever comes
  // back: a one-line explanation instead of an empty file.
  const { userId, refusal } = await getRouteReader(
    "Sign in to export your feeds.",
  );
  if (refusal) {
    return refusal;
  }

  const opml = await exportOpml(userId);

  return new Response(opml, {
    status: 200,
    headers: {
      "Content-Type": "text/x-opml; charset=utf-8",
      "Content-Disposition": 'attachment; filename="briefing-officer.opml"',
      "Cache-Control": "private, no-store",
    },
  });
};

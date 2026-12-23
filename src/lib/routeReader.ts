import { getSession } from "@/lib/repository/userRepository";
import { textResponse } from "@/lib/textResponse";

type RouteReader =
  | { userId: string; refusal?: undefined }
  | { userId?: undefined; refusal: Response };

/**
 * The id of the reader a request to a route handler comes from or, when they
 * are signed out, the 401 to return: `signedOutText` as plain text, which may
 * be empty, or for null neither a body nor a content type. A failing session
 * lookup throws, so it is a 500, not a refusal.
 *
 * Pages and server actions use `getUserId` instead, which redirects to sign in.
 */
export const getRouteReader = async (
  signedOutText: string | null,
): Promise<RouteReader> => {
  const session = await getSession();
  if (session) {
    return { userId: session.user.id };
  }

  return {
    refusal:
      signedOutText === null
        ? new Response(null, { status: 401 })
        : textResponse(signedOutText, 401),
  };
};

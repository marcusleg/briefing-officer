import { auth } from "@/lib/auth";
import { headers } from "next/headers";

/**
 * The id of the signed-in reader, from the request's session. Server actions,
 * routes and pages resolve the reader here and pass the id to the data
 * functions, which never read the session themselves.
 */
export const getUserId = async () => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    throw new Error("Not authenticated");
  }

  return session.user.id;
};

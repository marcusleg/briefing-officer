import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

export type Session = typeof auth.$Infer.Session;

/**
 * The request's session, or null when the reader is signed out. For code where
 * being signed out is a normal case, such as the navigation. Cached, so one
 * render looks the session up once however many components ask.
 */
export const getSession = cache(async (): Promise<Session | null> =>
  auth.api.getSession({ headers: await headers() }),
);

/**
 * The id of the signed-in reader, from the request's session. Server actions
 * and pages resolve the reader here, routes with `getRouteReader`, and pass the
 * id to the data functions, which never read the session themselves.
 *
 * A reader without a session is sent to sign in. The proxy already redirects
 * signed-out readers with the requested page as `callbackURL`; this only
 * catches a session that ends between the proxy's check and the render, and a
 * server component does not know its own URL, so it sends them to plain
 * `/sign-in`.
 */
export const getUserId = cache(async (): Promise<string> => {
  const session = await getSession();

  if (!session) {
    redirect("/sign-in");
  }

  return session.user.id;
});

import { signInPathReturningTo } from "@/lib/safe-callback-url";
import { getSessionCookie } from "better-auth/cookies";
import { NextRequest, NextResponse } from "next/server";

export async function proxy(request: NextRequest) {
  const sessionCookie = getSessionCookie(request);

  if (!sessionCookie) {
    const { pathname, search } = request.nextUrl;
    return NextResponse.redirect(
      new URL(signInPathReturningTo(pathname + search), request.url),
    );
  }

  return NextResponse.next();
}

// Every page under /feed requires a session, so the whole subtree is matched
// rather than enumerated. An enumeration leaves each new route unprotected
// until someone remembers to add it. /settings and /chat are matched for the
// same reason.
//
// This only redirects; it does not authorize. The cookie is checked for
// presence, not validity, so each page still establishes the session itself
// and scopes its queries by user.
export const config = {
  matcher: [
    "/feed",
    "/feed/:path*",
    "/settings",
    "/settings/:path*",
    "/chat",
    "/chat/:path*",
  ],
};

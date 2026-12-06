import { auth } from "@/lib/auth";
import { signInPathReturningTo } from "@/lib/safe-callback-url";
import { NextRequest, NextResponse } from "next/server";

export async function proxy(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers });

  if (!session) {
    const { pathname, search } = request.nextUrl;
    return NextResponse.redirect(
      new URL(signInPathReturningTo(pathname + search), request.url),
    );
  }

  return NextResponse.next();
}

// Every page under /feed requires a session, so the whole subtree is matched
// rather than enumerated. An enumeration leaves each new route unprotected
// until someone remembers to add it. /settings, /chat and /admin are matched
// for the same reason.
//
// The proxy asks Better Auth whether the session is valid, so a reader whose
// session has ended (signed out from another browser, expired, or account
// disabled) is sent to sign in and returns to the requested page afterward.
// This only redirects; it does not authorize. Each page still resolves the
// reader itself and scopes its queries by user.
export const config = {
  matcher: [
    "/feed",
    "/feed/:path*",
    "/settings",
    "/settings/:path*",
    "/chat",
    "/chat/:path*",
    "/admin",
    "/admin/:path*",
  ],
};

import { NextResponse, type NextRequest } from "next/server";

// Optimistic gate only: real authorisation happens in every page, action and
// route against the database session. This just skips rendering for visitors
// without a session cookie.
export function proxy(request: NextRequest) {
  if (!request.cookies.has("cloudnest_session")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(request.nextUrl.pathname + request.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard", "/files/:path*", "/file/:path*", "/shared", "/search", "/trash", "/analytics"],
};

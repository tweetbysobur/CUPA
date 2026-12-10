import { NextResponse } from "next/server";

// First layer of route protection: without a session cookie, app pages
// redirect to sign-in. The cookie's validity is checked by the API on every
// request; the client redirects again if the API answers 401.
const PUBLIC_PATHS = ["/sign-in", "/sign-up", "/verify-email", "/forgot-password", "/reset-password", "/privacy", "/terms"];
const SESSION_COOKIES = ["__Host-cupa_session", "cupa_session"];

export function proxy(request) {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();
  if (SESSION_COOKIES.some((name) => request.cookies.has(name))) return NextResponse.next();
  const url = new URL("/sign-in", request.url);
  if (pathname !== "/") url.searchParams.set("next", `${pathname}${search}`);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|brand/).*)"],
};

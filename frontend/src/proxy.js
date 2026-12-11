import { NextResponse } from "next/server";

// First layer of route protection: without a session cookie, app pages
// redirect to sign-in. Any other unknown address falls through to the CUPA
// "Page not found" page instead of the sign-in screen. The cookie's validity is checked by the API on every
// request; the client redirects again if the API answers 401.
// "/" is the exception: without a session cookie it shows the landing page
// (rewritten, so the address stays "/"); with one it shows the Overview.
const LANDING_PATH = "/home";
const PUBLIC_PATHS = [LANDING_PATH, "/docs", "/sign-in", "/sign-up", "/verify-email", "/forgot-password", "/reset-password", "/privacy", "/terms"];
const APP_PATHS = ["/actions", "/guardian", "/investigator", "/notifications", "/portfolio", "/safe-trade", "/settings", "/threats", "/tokens", "/wallets"];
const SESSION_COOKIES = ["__Host-cupa_session", "cupa_session"];

export function proxy(request) {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();
  if (SESSION_COOKIES.some((name) => request.cookies.has(name))) return NextResponse.next();
  if (pathname === "/") return NextResponse.rewrite(new URL(LANDING_PATH, request.url));
  if (!APP_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();
  const url = new URL("/sign-in", request.url);
  url.searchParams.set("next", `${pathname}${search}`);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|brand/).*)"],
};

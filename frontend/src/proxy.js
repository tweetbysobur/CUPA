import { NextResponse } from "next/server";

// The only job here is the home page: without a session cookie "/" shows the landing
// page (rewritten, so the address stays "/"); with one it shows the Overview.
// App pages are not redirected. Without a valid session they show a sign-in prompt
// in place of their content (RequireSession), and any unknown address reaches the
// CUPA "Page not found" page. The API checks the session on every request.
const LANDING_PATH = "/home";
const SESSION_COOKIES = ["__Host-cupa_session", "cupa_session"];

export function proxy(request) {
  if (request.nextUrl.pathname !== "/") return NextResponse.next();
  if (SESSION_COOKIES.some((name) => request.cookies.has(name))) return NextResponse.next();
  return NextResponse.rewrite(new URL(LANDING_PATH, request.url));
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|brand/).*)"],
};

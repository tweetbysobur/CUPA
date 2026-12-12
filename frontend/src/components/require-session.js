"use client";

import { usePathname } from "next/navigation";
import { useSession } from "@/components/session-provider";
import { SignInPrompt } from "@/components/errors/sign-in-prompt";
import { Button } from "@/components/ui/button";

// Route protection: the API decides whether the session is valid. Without one, the page
// shows a sign-in prompt in place of its content (no redirect), so the visitor keeps the
// address they opened and comes back to it after signing in.
export function RequireSession({ children }) {
  const session = useSession();
  const pathname = usePathname();

  // children are always rendered (Cache Components validates every segment) but
  // stay hidden until the API confirms the session. Components that need the
  // user read it from useSession and render nothing without it.
  const authed = session.status === "authenticated";
  return (
    <>
      {!authed && <Gate session={session} pathname={pathname} />}
      <div hidden={!authed}>{children}</div>
    </>
  );
}

function Gate({ session, pathname }) {
  if (session.status === "anonymous") return <SignInPrompt pathname={pathname} />;
  if (session.status === "unavailable") {
    return (
      <div role="alert" className="mx-auto mt-24 max-w-sm px-4 text-center">
        <p className="text-sm text-fg">CUPA could not be reached.</p>
        <p className="mt-1 text-sm text-fg-2">Your session could not be checked. Try again in a moment.</p>
        <Button onClick={session.refresh} className="mt-4">
          Try again
        </Button>
      </div>
    );
  }
  return (
    <p role="status" className="mt-24 text-center text-sm text-fg-2">
      Loading
    </p>
  );
}

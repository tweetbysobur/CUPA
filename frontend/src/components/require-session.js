"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";

// Second layer of route protection: the API decides whether the session is valid.
export function RequireSession({ children }) {
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (session.status === "anonymous") {
      router.replace(pathname === "/" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(pathname)}`);
    }
  }, [session.status, pathname, router]);

  // children are always rendered (Cache Components validates every segment) but
  // stay hidden until the API confirms the session. Components that need the
  // user read it from useSession and render nothing without it.
  const authed = session.status === "authenticated";
  return (
    <>
      {!authed && <Gate session={session} />}
      <div hidden={!authed}>{children}</div>
    </>
  );
}

function Gate({ session }) {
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

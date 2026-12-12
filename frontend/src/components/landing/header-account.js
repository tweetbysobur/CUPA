"use client";

import Link from "next/link";
import { useSession } from "@/components/session-provider";

// Signed in, the landing page leads back into the app. Signed out, it offers sign-in.
export function HeaderAccount() {
  const session = useSession();
  const signedIn = session.status === "authenticated";
  return (
    <Link href={signedIn ? "/" : "/sign-in"} className="inline-flex h-10 items-center rounded-md bg-brand px-4 text-[14px] font-medium text-on-brand transition-colors hover:bg-brand-strong">
      {signedIn ? "Open CUPA" : "Sign in"}
    </Link>
  );
}

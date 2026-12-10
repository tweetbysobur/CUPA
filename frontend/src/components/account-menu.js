"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";

export function AccountMenu({ collapsed = false }) {
  const session = useSession();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!session.user) return null;

  async function signOut() {
    setPending(true);
    setFailed(false);
    const res = await session.signOut();
    setPending(false);
    if (res.kind === "ok" || res.status === 401) router.replace("/sign-in");
    else setFailed(true);
  }

  if (collapsed) {
    const initial = (session.user.name || session.user.email || "?").trim().charAt(0).toUpperCase();
    return (
      <div className="flex justify-center border-t border-border-soft pt-4">
        <span title={`${session.user.name ?? ""} ${session.user.email ?? ""}`.trim()} className="inline-flex size-8 items-center justify-center rounded-full bg-brand-soft text-xs font-medium text-brand-strong">
          {initial}
          <span className="sr-only">Signed in as {session.user.email}. Expand the sidebar to sign out.</span>
        </span>
      </div>
    );
  }

  return (
    <div className="border-t border-border-soft px-3 pt-4">
      <div className="px-3">
        <p className="truncate text-sm text-fg">{session.user.name}</p>
        <p className="truncate text-xs text-fg-2">{session.user.email}</p>
      </div>
      <Button variant="ghost" onClick={signOut} disabled={pending} className="mt-2 w-full">
        {pending ? "Signing out" : "Sign out"}
      </Button>
      {failed && (
        <p role="alert" className="px-3 text-xs text-danger">
          Sign-out failed. Try again.
        </p>
      )}
    </div>
  );
}

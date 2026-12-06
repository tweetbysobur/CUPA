"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";

export function AccountMenu() {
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

  return (
    <div className="border-t border-border px-3 pt-4">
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
